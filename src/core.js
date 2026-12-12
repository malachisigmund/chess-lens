/* Chess Lens core: position features, tactic detection, move grading, aggregation.
   Runs in the browser (window.Chess from chess.js) and in Node (global.Chess). */
(function (G) {
'use strict';
const Chess = G.Chess;
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const LETTER = { p: '', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K' };
const FILES = 'abcdefgh';
const fOf = s => s.charCodeAt(0) - 97;
const rOf = s => s.charCodeAt(1) - 49;
const sq = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8) ? FILES[f] + (r + 1) : null;
const other = c => (c === 'w' ? 'b' : 'w');
const SIDE = { w: 'White', b: 'Black' };
const ROOK_D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISH_D = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ALL_SQ = []; for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) ALL_SQ.push(FILES[f] + (r + 1));

function load(fen) { try { return new Chess(fen, { skipValidation: true }); } catch (e) { return null; } }
function withTurn(fen, c) { const p = fen.split(' '); p[1] = c; p[3] = '-'; return p.join(' '); }
function pieceList(ch) {
  const out = [];
  for (const row of ch.board()) for (const x of row) if (x) out.push(x);
  return out;
}
function pname(p) { return NAME[p.type]; }
function plabel(p, s) { return (p.type === 'p' ? 'pawn' : NAME[p.type]) + ' on ' + s; }
function material(ch) {
  const m = { w: 0, b: 0 }, cnt = { w: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 } };
  for (const p of pieceList(ch)) { if (p.type !== 'k') m[p.color] += VAL[p.type]; cnt[p.color][p.type]++; }
  return { w: m.w, b: m.b, cnt };
}
function balance(ch, c) { const m = material(ch); return c === 'w' ? m.w - m.b : m.b - m.w; }
function kingSq(ch, c) { const k = ch.findPiece({ type: 'k', color: c }); return k && k[0]; }
function att(ch, s, c) { try { return ch.attackers(s, c); } catch (e) { return []; } }

/* ---------- move helpers ---------- */
function uciObj(u) { return { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.length > 4 ? u[4] : undefined }; }
function tryMove(ch, u) { try { return ch.move(uciObj(u)); } catch (e) { return null; } }
function toUci(m) { return m.from + m.to + (m.promotion || ''); }
function pvSan(fen, pv, max) {
  const ch = load(fen); const out = [];
  if (!ch || !pv) return out;
  for (const u of pv.slice(0, max || 10)) { const m = tryMove(ch, u); if (!m) break; out.push(m.san); }
  return out;
}
/* numbered SAN line, e.g. "23.Nf5 gxf5 24.Qg3+" */
function lineText(fen, pv, max) {
  const ch = load(fen); if (!ch || !pv) return '';
  let n = +fen.split(' ')[5] || 1, turn = fen.split(' ')[1];
  const parts = [];
  for (const u of pv.slice(0, max || 8)) {
    const m = tryMove(ch, u); if (!m) break;
    if (turn === 'w') parts.push(n + '.' + m.san); else parts.push((parts.length ? '' : n + '…') + m.san);
    if (turn === 'b') n++;
    turn = other(turn);
  }
  return parts.join(' ');
}
function sanOf(fen, u) { const ch = load(fen); const m = ch && tryMove(ch, u); return m ? m.san : u; }

/* ---------- evaluation maths (Lichess/Chess.com-style win% model) ---------- */
function winPct(cp, mate) {
  if (mate != null) return mate > 0 ? 100 : mate < 0 ? 0 : 0;
  const c = Math.max(-1500, Math.min(1500, cp || 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}
function lineWP(l) { return l ? winPct(l.cp, l.mate) : null; }
function moveAcc(loss) { return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669)); }
function gameAcc(accs) {
  if (!accs.length) return null;
  const mean = accs.reduce((a, b) => a + b, 0) / accs.length;
  const harm = accs.length / accs.reduce((a, b) => a + 1 / Math.max(b, 1), 0);
  return (mean + harm) / 2;
}
function fmtEval(cp, mate) {
  if (mate != null) return (mate > 0 ? '+M' : '-M') + Math.abs(mate);
  const v = (cp || 0) / 100; return (v > 0 ? '+' : '') + v.toFixed(1);
}

/* ---------- phases & endgame types ---------- */
function phaseOf(ch, fullmove) {
  let pieces = 0, queens = 0;
  for (const p of pieceList(ch)) { if (p.type !== 'p' && p.type !== 'k') pieces++; if (p.type === 'q') queens++; }
  if (pieces <= 6 || (queens === 0 && pieces <= 8)) return 'endgame';
  if (fullmove <= 12 && pieces >= 11) return 'opening';
  return 'middlegame';
}
function endgameType(ch) {
  const m = material(ch).cnt; const t = k => m.w[k] + m.b[k];
  const minors = t('n') + t('b'), rooks = t('r'), queens = t('q');
  if (minors + rooks + queens === 0) return 'Pawn endgame';
  if (queens === 0 && minors === 0) return 'Rook endgame';
  if (rooks === 0 && minors === 0) return 'Queen endgame';
  if (queens === 0 && rooks === 0) {
    if (t('n') === 0) return 'Bishop endgame';
    if (t('b') === 0) return 'Knight endgame';
    return 'Minor-piece endgame';
  }
  if (queens === 0 && rooks > 0 && minors > 0) return 'Rook and minor endgame';
  return 'Mixed endgame';
}

/* ---------- position features ---------- */
function kingZone(ks, c) {
  if (!ks) return [];
  const f = fOf(ks), r = rOf(ks), out = [];
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) { const s = sq(f + df, r + dr); if (s) out.push(s); }
  const fw = c === 'w' ? 2 : -2;
  for (let df = -1; df <= 1; df++) { const s = sq(f + df, r + fw); if (s) out.push(s); }
  return out;
}
function adjacent(k) {
  const out = []; const f = fOf(k), r = rOf(k);
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) { if (!df && !dr) continue; const s = sq(f + df, r + dr); if (s) out.push(s); }
  return out;
}
function pawnInfo(ch) {
  const P = { w: [], b: [] };
  for (const row of ch.board()) for (const x of row) if (x && x.type === 'p') P[x.color].push(x.square);
  const res = {};
  for (const c of ['w', 'b']) {
    const mine = P[c], theirs = P[other(c)], dir = c === 'w' ? 1 : -1;
    const files = new Array(8).fill(0); mine.forEach(s => files[fOf(s)]++);
    const isolated = [], doubled = [], passed = [], backward = [];
    for (const s of mine) {
      const f = fOf(s), r = rOf(s);
      if ((files[f - 1] || 0) === 0 && (files[f + 1] || 0) === 0) isolated.push(s);
      if (files[f] > 1) doubled.push(s);
      const ahead = theirs.filter(t => Math.abs(fOf(t) - f) <= 1 && (dir > 0 ? rOf(t) > r : rOf(t) < r));
      if (!ahead.length) passed.push(s);
      // backward: no friendly pawn on adjacent files level or behind, and stop square hit by enemy pawn
      const support = mine.filter(t => Math.abs(fOf(t) - f) === 1 && (dir > 0 ? rOf(t) <= r : rOf(t) >= r));
      const stop = sq(f, r + dir);
      if (!support.length && stop && !isolated.includes(s)) {
        const hit = theirs.some(t => Math.abs(fOf(t) - f) === 1 && rOf(t) === r + 2 * dir);
        if (hit) backward.push(s);
      }
    }
    let islands = 0; for (let f = 0; f < 8; f++) if (files[f] && !files[f - 1]) islands++;
    const protectedPassed = passed.filter(s => {
      const f = fOf(s), r = rOf(s);
      return mine.some(t => Math.abs(fOf(t) - f) === 1 && rOf(t) === r - dir);
    });
    res[c] = { pawns: mine, files, isolated, doubled: [...new Set(doubled)], passed, backward, islands, protectedPassed };
  }
  return res;
}
function canPawnAttack(pi, c, s) {
  // can a pawn of colour c ever attack square s (pawn on adjacent file, behind s)?
  const f = fOf(s), r = rOf(s), dir = c === 'w' ? 1 : -1;
  return pi[c].pawns.some(t => Math.abs(fOf(t) - f) === 1 && (dir > 0 ? rOf(t) < r : rOf(t) > r));
}
function features(fen) {
  const ch = load(fen); if (!ch) return null;
  const pieces = pieceList(ch);
  const pi = pawnInfo(ch);
  const mat = material(ch);
  const F = {};
  const mob = {};
  for (const c of ['w', 'b']) { const t = load(withTurn(fen, c)); mob[c] = t ? t.moves({ verbose: true }) : []; }
  const fullmove = +fen.split(' ')[5] || 1;
  for (const c of ['w', 'b']) {
    const o = other(c), ks = kingSq(ch, c);
    const f = {};
    f.material = mat[c]; f.count = mat.cnt[c];
    f.bishopPair = mat.cnt[c].b >= 2;
    f.mobility = mob[c].length;
    const perPiece = {};
    for (const m of mob[c]) { perPiece[m.from] = (perPiece[m.from] || 0) + 1; }
    f.pieceMob = perPiece;
    // king safety
    const kf = ks ? fOf(ks) : 4, kr = ks ? rOf(ks) : 0;
    const home = c === 'w' ? 0 : 7, dir = c === 'w' ? 1 : -1;
    f.kingSq = ks;
    f.castled = !!ks && Math.abs(kr - home) <= 1 && (kf >= 6 || kf <= 2);
    let shield = 0;
    for (let df = -1; df <= 1; df++) for (const dr of [1, 2]) { const s = sq(kf + df, kr + dr * dir); const p = s && ch.get(s); if (p && p.type === 'p' && p.color === c) shield++; }
    f.shield = shield;
    const openNear = [];
    for (let df = -1; df <= 1; df++) { const ff = kf + df; if (ff < 0 || ff > 7) continue; if (!pi[c].files[ff]) openNear.push((pi[o].files[ff] ? 'half-open ' : 'open ') + FILES[ff] + '-file'); }
    f.openNearKing = openNear;
    const zone = kingZone(ks, c);
    const attackers = new Set(); let hits = 0;
    for (const s of zone) { const a = att(ch, s, o); hits += a.length; a.forEach(x => { const p = ch.get(x); if (p && p.type !== 'k' && p.type !== 'p') attackers.add(x); }); }
    f.kingAttackers = [...attackers]; f.kingHits = hits;
    let defenders = 0; for (const s of zone) defenders += att(ch, s, c).filter(x => { const p = ch.get(x); return p && p.type !== 'k'; }).length;
    f.kingDefense = defenders;
    f.kingDanger = Math.max(0, hits * 2 + attackers.size * 6 - shield * 4 - (f.castled ? 6 : 0) - defenders + openNear.length * 5 + (ks && !f.castled && fullmove > 10 && pieces.length > 14 ? 8 : 0));
    // pawns
    f.pawns = pi[c];
    // pieces
    const outposts = [], rooksOpen = [], rooksHalf = [], rooks7 = [], badBishops = [], loose = [], attacked = [], trapped = [], lowMob = [], undeveloped = [];
    const seventh = c === 'w' ? 6 : 1;
    for (const p of pieces.filter(x => x.color === c)) {
      const s = p.square, fl = fOf(s), rk = rOf(s);
      const enemyHalf = c === 'w' ? rk >= 3 && rk <= 5 : rk >= 2 && rk <= 4;
      if ((p.type === 'n' || p.type === 'b') && enemyHalf) {
        const supported = att(ch, s, c).some(x => { const q = ch.get(x); return q && q.type === 'p'; });
        if (supported && !canPawnAttack(pi, o, s)) outposts.push(s);
      }
      if (p.type === 'r') {
        if (!pi[c].files[fl] && !pi[o].files[fl]) rooksOpen.push(s);
        else if (!pi[c].files[fl]) rooksHalf.push(s);
        if (rk === seventh) rooks7.push(s);
      }
      if (p.type === 'b') {
        const light = (fl + rk) % 2 === 1;
        const same = pi[c].pawns.filter(t => ((fOf(t) + rOf(t)) % 2 === 1) === light).length;
        const blockedCentral = pi[c].pawns.filter(t => ((fOf(t) + rOf(t)) % 2 === 1) === light && fOf(t) >= 2 && fOf(t) <= 5 && ch.get(sq(fOf(t), rOf(t) + (c === 'w' ? 1 : -1)) || 'a1') && sq(fOf(t), rOf(t) + (c === 'w' ? 1 : -1))).length;
        if (same >= 5 || (same >= 4 && blockedCentral >= 2)) badBishops.push(s);
      }
      if (p.type !== 'k') {
        const def = att(ch, s, c).length, by = att(ch, s, o);
        if (p.type !== 'p' && def === 0) loose.push(s);
        if (by.length) {
          const minA = Math.min(...by.map(x => VAL[ch.get(x).type]));
          if (def === 0 || minA < VAL[p.type]) attacked.push({ s, type: p.type, gain: def === 0 ? VAL[p.type] : VAL[p.type] - minA });
        }
        if (p.type !== 'p') {
          const mv = perPiece[s] || 0;
          if (mv <= 2 && (p.type === 'n' || p.type === 'b' || (p.type === 'q'))) lowMob.push({ s, type: p.type, mv });
        }
      }
      if ((p.type === 'n' || p.type === 'b') && rk === (c === 'w' ? 0 : 7)) undeveloped.push(s);
    }
    f.outposts = outposts; f.rooksOpen = rooksOpen; f.rooksHalf = rooksHalf; f.rooks7 = rooks7; f.badBishops = badBishops;
    f.loose = loose; f.enPrise = attacked.sort((a, b) => b.gain - a.gain); f.lowMob = lowMob; f.undeveloped = undeveloped;
    // space & centre
    let space = 0; const center = ['d4', 'e4', 'd5', 'e5']; let cen = 0;
    for (const s of ALL_SQ) {
      const r = rOf(s); const theirHalf = c === 'w' ? r >= 4 : r <= 3;
      if (theirHalf && att(ch, s, c).length) space++;
    }
    for (const s of center) { cen += att(ch, s, c).length; const p = ch.get(s); if (p && p.color === c) cen += p.type === 'p' ? 2 : 1; }
    f.space = space; f.center = cen;
    // holes in own camp that enemy knights could use
    const holes = [];
    for (let ff = 1; ff <= 6; ff++) for (const rr of (c === 'w' ? [2, 3] : [5, 4])) { const s = sq(ff, rr); if (!canPawnAttack(pi, c, s) && att(ch, s, o).length && !(ch.get(s) && ch.get(s).color === c && ch.get(s).type === 'p')) holes.push(s); }
    f.holes = holes;
    // forcing options (as if it were c's turn)
    const ms = mob[c];
    f.checks = ms.filter(m => m.san.includes('+') || m.san.includes('#')).map(m => m.san);
    f.captures = ms.filter(m => m.captured).map(m => m.san);
    F[c] = f;
  }
  F.turn = ch.turn(); F.fullmove = fullmove; F.phase = phaseOf(ch, fullmove); F.endgame = F.phase === 'endgame' ? endgameType(ch) : null;
  F.inCheck = ch.inCheck(); F.ch = ch;
  return F;
}

/* ---------- tactic detection (tags use Chess.com's tactic names) ---------- */
function rayTargets(ch, from, dirs) {
  // returns for each direction the first two pieces met [{s,p},{s,p}]
  const out = [];
  const f0 = fOf(from), r0 = rOf(from);
  for (const [df, dr] of dirs) {
    const hit = []; let f = f0 + df, r = r0 + dr;
    while (f >= 0 && f < 8 && r >= 0 && r < 8 && hit.length < 2) { const s = sq(f, r); const p = ch.get(s); if (p) hit.push({ s, p }); f += df; r += dr; }
    out.push(hit);
  }
  return out;
}
function dirsFor(t) { return t === 'r' ? ROOK_D : t === 'b' ? BISH_D : t === 'q' ? ROOK_D.concat(BISH_D) : []; }
function between(a, b) {
  const fa = fOf(a), ra = rOf(a), fb = fOf(b), rb = rOf(b);
  const df = Math.sign(fb - fa), dr = Math.sign(rb - ra);
  if (!(fa === fb || ra === rb || Math.abs(fa - fb) === Math.abs(ra - rb))) return null;
  const out = []; let f = fa + df, r = ra + dr;
  while (f !== fb || r !== rb) { out.push(sq(f, r)); f += df; r += dr; }
  return out;
}
function isDefended(ch, s, c) { return att(ch, s, c).length > 0; }

function detectMotifs(fen, uci, pvAfter, ctx) {
  // fen: position before move; uci: the (winning/critical) move; pvAfter: continuation after uci
  // ctx: {mate: mover-POV mate count or null, wpBest, wpSecond, prevMove: {to, captured}}
  ctx = ctx || {};
  const tags = [];
  const add = (tag, detail) => { if (!tags.some(t => t.tag === tag)) tags.push({ tag, detail }); };
  const c0 = load(fen); if (!c0) return tags;
  const me = c0.turn(), op = other(me);
  const bal0 = balance(c0, me);
  const fullmove = +fen.split(' ')[5] || 1;
  const phase = phaseOf(c0, fullmove);
  const oppKing0 = kingSq(c0, op);
  const c1 = load(fen); const mv = tryMove(c1, uci); if (!mv) return tags;
  const ksOp = kingSq(c1, op);
  const san = mv.san;
  // play the PV
  const line = [load(c1.fen())]; const moves = [mv];
  const cpv = load(c1.fen());
  for (const u of (pvAfter || []).slice(0, 9)) { const m = tryMove(cpv, u); if (!m) break; moves.push(m); line.push(load(cpv.fen())); }
  const finalPos = line[line.length - 1];
  const mate = ctx.mate;
  // material track (mover POV) after each ply
  const bals = line.map(p => balance(p, me));

  /* mates */
  if (mate != null && mate > 0) {
    add(mate === 1 ? 'Mate in 1' : mate === 2 ? 'Mate in 2' : 'Mate in 3+', 'Forced mate in ' + mate);
    if (finalPos.isCheckmate()) {
      const k = kingSq(finalPos, op), last = moves[moves.length - 1];
      const mated = material(finalPos);
      if (mated.cnt[op].p + mated.cnt[op].n + mated.cnt[op].b + mated.cnt[op].r + mated.cnt[op].q === 0) add('Basic Checkmates', 'Mating a lone king');
      const backRank = op === 'w' ? 0 : 7;
      if (k && rOf(k) === backRank && (last.piece === 'r' || last.piece === 'q') && rOf(last.to) === backRank) add('Back Rank', 'The king is trapped on its back rank behind its own pawns');
      if (last.piece === 'n') {
        const around = adjacent(k);
        if (around.every(s => { const p = finalPos.get(s); return p && p.color === op; })) add('Smothered Mate', 'Knight mates a king boxed in by its own pieces');
      }
      if (last.piece === 'q' && k && Math.max(Math.abs(fOf(last.to) - fOf(k)), Math.abs(rOf(last.to) - rOf(k))) === 1 && isDefended(finalPos, last.to, me)) add('Support Mate', 'Queen mates right next to the king, protected by another piece');
      if (mate >= 2) add('Mating Net', 'The king is caught in a net of checks and covered squares');
    }
  }
  /* double / discovered check & attack */
  const chk = c1.inCheck();
  if (chk && ksOp) {
    const a = att(c1, ksOp, me);
    if (a.length >= 2) add('Double Check', LETTER[mv.piece] + mv.to + ' gives check with two pieces at once');
  }
  for (const p of pieceList(c1).filter(x => x.color === me && 'rbq'.includes(x.type) && x.square !== mv.to)) {
    for (const hit of rayTargets(c1, p.square, dirsFor(p.type))) {
      const t = hit[0]; if (!t || t.p.color !== op) continue;
      const seg = between(p.square, t.s); if (!seg || !seg.includes(mv.from)) continue;
      const before = rayTargets(c0, p.square, dirsFor(p.type)).some(h => h[0] && h[0].s === t.s);
      if (before) continue;
      if (t.p.type === 'k') add('Discovered Attack/Check', 'Moving the ' + NAME[mv.piece] + ' uncovers check from the ' + NAME[p.type] + ' on ' + p.square);
      else if (VAL[t.p.type] >= 3 && (VAL[t.p.type] > VAL[p.type] || !isDefended(c1, t.s, op))) add('Discovered Attack/Check', 'Moving the ' + NAME[mv.piece] + ' uncovers an attack by the ' + NAME[p.type] + ' on the ' + NAME[t.p.type] + ' on ' + t.s);
    }
  }
  /* windmill: repeated discovered checks */
  { let disc = 0; for (let i = 0; i < moves.length; i += 2) { const pos = line[i]; if (pos.inCheck()) { const k = kingSq(pos, op); if (k && !att(pos, k, me).includes(moves[i].to)) disc++; } } if (disc >= 2) add('Windmill', 'A see-saw of discovered checks collects material'); }
  /* fork */
  {
    const targets = [];
    const t1 = load(withTurn(c1.fen(), me));
    const attackedByMoved = t1 ? t1.moves({ square: mv.to, verbose: true }).filter(m => m.captured).map(m => m.to) : [];
    if (chk && ksOp && att(c1, ksOp, me).includes(mv.to)) targets.push({ s: ksOp, p: { type: 'k' } });
    for (const s of attackedByMoved) {
      const p = c1.get(s); if (!p || p.color !== op || p.type === 'k') continue;
      if (VAL[p.type] > VAL[mv.piece] || !isDefended(c1, s, op)) targets.push({ s, p });
    }
    if (mv.piece === 'p') { // pawn forks by diagonal attack
      const dir = me === 'w' ? 1 : -1;
      for (const df of [-1, 1]) { const s = sq(fOf(mv.to) + df, rOf(mv.to) + dir); const p = s && c1.get(s); if (p && p.color === op && VAL[p.type] >= 3 && !targets.some(t => t.s === s)) targets.push({ s, p }); }
    }
    const moverSafe = !att(c1, mv.to, op).length || isDefended(c1, mv.to, me) || chk;
    targets.sort((a, b) => VAL[b.p.type] - VAL[a.p.type]);
    if (targets.length >= 2 && moverSafe) add('Fork / Double Attack', (LETTER[mv.piece] || 'The pawn on ') + mv.to + ' hits ' + targets.slice(0, 2).map(t => (t.p.type === 'k' ? 'the king' : 'the ' + NAME[t.p.type] + ' on ' + t.s)).join(' and '));
  }
  /* pins & skewers created by the moved slider */
  if ('rbq'.includes(mv.piece)) {
    for (const hit of rayTargets(c1, mv.to, dirsFor(mv.piece))) {
      if (hit.length < 2) continue; const [a, b] = hit;
      if (a.p.color !== op || b.p.color !== op) continue;
      if (a.p.type !== 'k' && a.p.type !== 'p' && (b.p.type === 'k' || (VAL[b.p.type] >= 5 && VAL[b.p.type] > VAL[a.p.type])))
        add('Pin', 'The ' + NAME[a.p.type] + ' on ' + a.s + ' is pinned to the ' + (b.p.type === 'k' ? 'king' : NAME[b.p.type]) + ' on ' + b.s);
      if ((a.p.type === 'k' || VAL[a.p.type] > VAL[b.p.type]) && VAL[b.p.type] >= 3)
        add('Skewer', 'The ' + (a.p.type === 'k' ? 'king' : NAME[a.p.type]) + ' must move and the ' + NAME[b.p.type] + ' on ' + b.s + ' behind it falls');
    }
  }
  /* exploiting an existing pin: attacking a pinned piece */
  if (ksOp) {
    const t1 = load(withTurn(c1.fen(), me));
    const hitSq = t1 ? t1.moves({ square: mv.to, verbose: true }).filter(m => m.captured).map(m => m.to) : [];
    for (const s of hitSq) {
      const p = c1.get(s); if (!p || p.type === 'k') continue;
      for (const sl of pieceList(c1).filter(x => x.color === me && 'rbq'.includes(x.type))) {
        const seg = between(sl.square, ksOp);
        if (seg && seg.includes(s) && seg.filter(x => c1.get(x)).length === 1 && dirsFor(sl.type).some(([df, dr]) => Math.sign(fOf(ksOp) - fOf(sl.square)) === df && Math.sign(rOf(ksOp) - rOf(sl.square)) === dr)) {
          add('Pin', 'Piles up on the pinned ' + NAME[p.type] + ' on ' + s); break;
        }
      }
    }
  }
  /* hanging piece */
  if (mv.captured) {
    const defended = att(c0, mv.to, op).length;
    if (!defended && VAL[mv.captured] >= 1) add('Hanging Piece', 'The ' + NAME[mv.captured] + ' on ' + mv.to + ' was undefended');
    else if (VAL[mv.captured] > VAL[mv.piece] && VAL[mv.captured] >= 3) add('Hanging Piece', 'The ' + NAME[mv.captured] + ' on ' + mv.to + ' falls to a cheaper ' + NAME[mv.piece]);
  }
  /* trapped piece */
  {
    const after = load(c1.fen());
    if (!after.inCheck()) for (const p of pieceList(after).filter(x => x.color === op && 'nbrq'.includes(x.type))) {
      const by = att(after, p.square, me); if (!by.length) continue;
      const minA = Math.min(...by.map(x => VAL[after.get(x).type]));
      if (!(minA < VAL[p.type] || !isDefended(after, p.square, op))) continue;
      const esc = after.turn() === op ? after.moves({ square: p.square, verbose: true }) : [];
      const safe = esc.filter(m => { const b2 = load(after.fen()); const mm = tryMove(b2, toUci(m)); if (!mm) return false; const a2 = att(b2, m.to, me); if (!a2.length) return true; const mA = Math.min(...a2.map(x => VAL[b2.get(x).type])); return mA >= VAL[p.type] && isDefended(b2, m.to, op); });
      if (!safe.length && VAL[p.type] >= 3 && bals[Math.min(bals.length - 1, 4)] >= bal0 + 2) { add('Trapped Piece', 'The ' + NAME[p.type] + ' on ' + p.square + ' has no safe square'); break; }
    }
  }
  /* promotion */
  if (mv.promotion) add(mv.promotion === 'q' ? 'Pawn Promotion' : 'Underpromotion', 'Promotes on ' + mv.to + (mv.promotion !== 'q' ? ' to a ' + NAME[mv.promotion] : ''));
  else if (moves.slice(0, 5).some((m, i) => i % 2 === 0 && m.promotion)) add('Pawn Promotion', 'The pawn reaches the last rank');
  /* sacrifice family */
  {
    let dip = 0, dipAt = -1;
    for (let i = 1; i < bals.length - 1 && i <= 6; i += 2) { const d = bal0 - Math.max(bals[i], bals[i + 1] != null ? bals[i + 1] : bals[i]); if (d > dip) { dip = d; dipAt = i; } }
    if (bals.length === 2 && bals[1] <= bal0 - 2 && finalPos.isCheckmate()) dip = bal0 - bals[1];
    const recovered = bals[bals.length - 1] >= bal0 || (mate != null && mate > 0) || (ctx.wpBest != null && ctx.wpBest >= 70);
    if (dip >= 2 && recovered) {
      const lost = dipAt > 0 && moves[dipAt] ? moves[dipAt].captured : mv.piece;
      if (lost === 'q') add('Queen Sacrifice', 'Gives up the queen for a winning follow-up');
      else if (lost === 'r' && dip <= 3) add('Exchange Sacrifice', 'Gives a rook for a minor piece');
      else add('Sacrifice', 'Gives up material (' + dip + ' point' + (dip > 1 ? 's' : '') + ') to get more back');
      // decoy / deflection: opponent's capture lands on our sacrifice square
      const reply = moves[1];
      if (reply && reply.to === mv.to && reply.captured) {
        if (reply.piece === 'k') add('Decoy/Deflection', 'Lures the king onto ' + mv.to);
        else {
          const wasGuarding = moves.slice(2).some((m, i) => i % 2 === 0 && m.captured && att(c0, m.to, op).includes(reply.from));
          add('Decoy/Deflection', wasGuarding ? 'Drags the ' + NAME[reply.piece] + ' away from its defensive job' : 'Lures the ' + NAME[reply.piece] + ' onto ' + mv.to);
        }
      }
      // clearance
      const next = moves[2];
      if (next && (next.to === mv.from || (between(next.from, next.to) || []).includes(mv.from))) add('Clearance Sacrifice', 'Clears ' + mv.from + ' for the ' + NAME[next.piece]);
    }
  }
  /* decoy / deflection without a big sacrifice: the recapturing piece abandons a defensive job */
  {
    const reply = moves[1], next = moves[2];
    if (reply && next && reply.captured && reply.to === mv.to && next.captured && next.to !== mv.to && att(c0, next.to, op).includes(reply.from))
      add('Decoy/Deflection', (reply.piece === 'k' ? 'Lures the king' : 'Drags the ' + NAME[reply.piece]) + ' from ' + reply.from + ' to ' + mv.to + ', away from guarding the ' + NAME[next.captured] + ' on ' + next.to);
  }
  /* removal of the defender */
  if (mv.captured && moves.length >= 3) {
    for (let i = 2; i < moves.length && i <= 4; i += 2) {
      const m = moves[i]; if (!m.captured) continue;
      if (att(c0, m.to, op).includes(mv.to)) { add('Removal of the Defender', 'Takes the ' + NAME[mv.captured] + ' that guarded ' + m.to); break; }
    }
  }
  /* interference: our piece blocks an enemy slider's line to a square we then exploit */
  if (!mv.captured) {
    for (const e of pieceList(c0).filter(x => x.color === op && 'rbq'.includes(x.type))) {
      const seg0 = rayTargets(c0, e.square, dirsFor(e.type));
      for (const hit of seg0) {
        const t = hit[0]; if (!t) continue;
        const seg = between(e.square, t.s); if (!seg || !seg.includes(mv.to)) continue;
        if (moves.slice(2, 6).some((m, i) => i % 2 === 0 && (m.to === t.s))) add('Interference', 'Cuts the ' + NAME[e.type] + ' on ' + e.square + ' off from ' + t.s);
      }
    }
  }
  /* desperado */
  if (mv.captured) {
    const by = att(c0, mv.from, op);
    if (by.length && VAL[mv.captured] < VAL[mv.piece] && (!isDefended(c0, mv.from, me) || Math.min(...by.map(x => VAL[c0.get(x).type])) < VAL[mv.piece]) && moves[1] && moves[1].to === mv.to) add('Desperado', 'A doomed piece takes something with it');
  }
  /* zwischenzug */
  if (ctx.prevMove && ctx.prevMove.captured && mv.to !== ctx.prevMove.to) {
    const recap = c0.moves({ verbose: true }).some(m => m.to === ctx.prevMove.to);
    if (recap && (chk || mv.captured) && moves.slice(1, 5).some((m, i) => i % 2 === 1 && m.to === ctx.prevMove.to)) add('Zugzwang/Zwischenzug', 'An in-between move before recapturing on ' + ctx.prevMove.to);
  }
  /* perpetual & stalemate (defensive resources) */
  if (ctx.wpSecond != null && ctx.wpSecond < 25 && ctx.wpBest != null && ctx.wpBest > 35 && ctx.wpBest < 65) {
    const checks = moves.filter((m, i) => i % 2 === 0 && /[+#]/.test(m.san)).length;
    if (checks >= 2) add('Perpetual Check', 'Endless checks save a worse position');
    if (finalPos.isStalemate() || moves.some((m, i) => line[i].isStalemate())) add('Stalemate', 'Stalemate rescues the game');
    add('Defense', 'The only move that holds');
  }
  /* king-related */
  if (oppKing0) {
    const kf = fOf(oppKing0), kr = rOf(oppKing0), home = op === 'w' ? 0 : 7;
    const castled = Math.abs(kr - home) <= 1 && (kf >= 6 || kf <= 2);
    const zone = kingZone(oppKing0, op);
    const forcingOnKing = chk || zone.includes(mv.to) || moves.filter((m, i) => i % 2 === 0 && /[+#]/.test(m.san)).length >= 2;
    if (forcingOnKing && castled) add('Attacking the Castled King', 'Breaks open the castled king');
    else if (forcingOnKing) {
      const shield = [-1, 0, 1].reduce((n, df) => n + [1, 2].reduce((k, dr) => { const s = sq(kf + df, kr + (op === 'w' ? dr : -dr)); const p = s && c0.get(s); return k + (p && p.type === 'p' && p.color === op ? 1 : 0); }, 0), 0);
      if (shield <= 1 || !castled) add('Vulnerable King', 'Exploits a king with little cover');
    }
  }
  if ((mv.to === 'f7' && me === 'w') || (mv.to === 'f2' && me === 'b')) if (phase !== 'endgame') add('Attacking f7/f2', 'Strikes the weak ' + mv.to + ' square');
  if (mv.flags && mv.flags.includes('e')) add('En Passant', 'Captures en passant');
  /* simplification: already winning, trades down */
  if (ctx.wpBest != null && ctx.wpBest >= 80 && mv.captured && moves[1] && moves[1].captured && !tags.length && Math.abs(bals[Math.min(3, bals.length - 1)] - bal0) <= 1) add('Simplification', 'Trades pieces to reach an easily won position');
  if (phase === 'endgame' && tags.length && !tags.some(t => /Mate|Checkmates/.test(t.tag))) add('Endgame Tactic', 'A tactic in the endgame');
  if (!tags.length) {
    if (!mv.captured && !/[+#]/.test(san)) add('Quiet Move', 'A quiet move that creates an unstoppable threat');
    else if (mv.captured) add('Material Win', 'Wins material on ' + mv.to);
    else add('Vulnerable King', 'A forcing check that wins');
  }
  return tags;
}

/* ---------- per-game analysis from engine evals ---------- */
/* evals[i]: engine result at position i (side to move POV): {cp, mate, best, pv, cp2, mate2, best2, depth} or {terminal:'mate'|'stalemate'|'draw'} */
function terminalOf(ch) {
  if (ch.isCheckmate()) return 'mate';
  if (ch.isStalemate()) return 'stalemate';
  if (ch.isInsufficientMaterial() || ch.isDrawByFiftyMoves()) return 'draw';
  return null;
}
function wpOfEval(e) { if (!e) return 50; if (e.terminal) return e.terminal === 'mate' ? 0 : 50; return winPct(e.cp, e.mate); }
function wp2OfEval(e) { if (!e || e.terminal || (e.cp2 == null && e.mate2 == null)) return null; return winPct(e.cp2, e.mate2); }

function analyseGame(game, evals) {
  // game: {moves:[uci], startFen, userColor, clocks:[sec], base, inc, ...}
  const ch = load(game.startFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const recs = [];
  let prev = null;
  const spentLast = { w: null, b: null };
  for (let i = 0; i < game.moves.length; i++) {
    const fen = ch.fen();
    const side = ch.turn();
    const fullmove = +fen.split(' ')[5];
    const phase = phaseOf(ch, fullmove);
    const legalCount = ch.moves().length;
    const e = evals[i], e1 = evals[i + 1];
    const kzBefore = kingZoneHits(ch, side);
    const m = tryMove(ch, game.moves[i]);
    if (!m) break;
    const wpBefore = wpOfEval(e);
    let wpAfter = 100 - wpOfEval(e1);
    if (e1 && e1.terminal === 'mate') wpAfter = 100;
    const uci = toUci(m);
    if (e && uci === e.best) wpAfter = wpBefore;
    else if (e && uci === e.best2 && wp2OfEval(e) != null) wpAfter = wp2OfEval(e);
    const loss = Math.max(0, wpBefore - wpAfter);
    const wp2 = wp2OfEval(e);
    const gap = wp2 == null ? 0 : Math.max(0, wpBefore - wp2);
    const rec = {
      i, side, san: m.san, uci, piece: m.piece, captured: m.captured || null, check: /[+#]/.test(m.san),
      phase, fullmove, fen, legalCount, wpBefore, wpAfter, loss, gap, best: e && e.best, bestCp: e && e.cp, bestMate: e && e.mate,
      acc: moveAcc(loss), forced: legalCount === 1
    };
    // time
    if (game.clocks && game.clocks[i] != null) {
      rec.clock = game.clocks[i];
      const before = i >= 2 && game.clocks[i - 2] != null ? game.clocks[i - 2] : game.base;
      if (before != null) rec.spent = Math.max(0, before - game.clocks[i] + (i >= 2 ? (game.inc || 0) : 0));
    }
    // classification
    rec.cls = classify(rec, prev, e, e1, ch, game);
    // aggression telemetry (after the move)
    rec.kzAfter = kingZoneHits(ch, side);
    rec.kzGain = rec.kzAfter - kzBefore;
    rec.advance = side === 'w' ? rOf(m.to) : 7 - rOf(m.to);
    rec.imbalance = imbalanced(ch);
    rec.bal = balance(ch, side);
    // opportunities (puzzle-like moments)
    if (e && !e.terminal && e.best && wp2 != null && gap >= 12 && !rec.forced) {
      const winning = wpBefore >= 60;
      const motifs = detectMotifs(fen, e.best, e.pv ? e.pv.slice(1) : [], { mate: e.mate, wpBest: wpBefore, wpSecond: wp2, prevMove: prev && { to: prev.uci.slice(2, 4), captured: prev.captured } });
      const themes = winning ? motifs.map(t => t.tag) : ['Defense'].concat(motifs.map(t => t.tag).filter(t => t !== 'Defense'));
      rec.opp = { kind: winning ? 'tactic' : 'defense', themes: [...new Set(themes)], found: uci === e.best || loss < 4, details: motifs.map(t => t.detail).filter(Boolean).slice(0, 2) };
    }
    if (rec.opp && !rec.opp.found && e && e.best) {
      const bs = sanOf(fen, e.best);
      if (/[x+#]/.test(bs) && !m.captured && !/[+#]/.test(m.san)) rec.missedForcing = true;
    }
    // what an error allowed, and the mechanics of the error (for "why")
    if (loss >= 10 && e1 && !e1.terminal && e1.best && G.Core.errorMechanics) Object.assign(rec, G.Core.errorMechanics(fen, uci, e1));
    if (loss >= 10 && e1 && !e1.terminal && e1.best) {
      const motifs = detectMotifs(ch.fen(), e1.best, e1.pv ? e1.pv.slice(1) : [], { mate: e1.mate, wpBest: wpOfEval(e1), wpSecond: wp2OfEval(e1), prevMove: { to: m.to, captured: m.captured } });
      rec.allowed = motifs.map(t => t.tag);
      rec.allowedDetail = motifs.map(t => t.detail).filter(Boolean).slice(0, 2);
    }
    recs.push(rec);
    prev = rec;
  }
  return recs;
}
function kingZoneHits(ch, c) {
  const k = kingSq(ch, other(c)); if (!k) return 0;
  let n = 0; for (const s of kingZone(k, other(c))) n += att(ch, s, c).length; return n;
}
function imbalanced(ch) {
  const m = material(ch).cnt; const d = k => m.w[k] - m.b[k];
  const minor = d('n') + d('b');
  return (d('q') !== 0 || d('r') !== 0 || minor !== 0) && !(d('q') === 0 && d('r') === 0 && minor === 0) && Math.abs(material(ch).w - material(ch).b) <= 2;
}
function classify(rec, prev, e, e1, chAfter, game) {
  if (rec.forced) return 'Forced';
  if (!e || e.terminal) return 'Good';
  const L = rec.loss;
  if (rec.uci === e.best || L < 0.5) {
    // brilliant: sound sacrifice
    if (L < 2 && rec.wpBefore < 97 && rec.wpAfter >= 50 && e1 && e1.pv && isSacrifice(rec.fen, rec.uci, e1.pv)) return 'Brilliant';
    const recapture = prev && prev.captured && prev.uci.slice(2, 4) === rec.uci.slice(2, 4);
    if (rec.gap >= 12 && rec.wpBefore > 15 && rec.wpBefore < 95 && !recapture) return 'Great';
    if (rec.i < 10 && L < 2 && rec.wpBefore > 35 && rec.wpBefore < 65) return 'Book';
    return 'Best';
  }
  if (rec.i < 10 && L < 2 && rec.wpBefore > 35 && rec.wpBefore < 65) return 'Book';
  if (L < 2) return 'Excellent';
  if (L < 5) return 'Good';
  const missed = rec.gap >= 12 && rec.wpBefore >= 65 && rec.wpAfter >= 35;
  if (L < 10) return 'Inaccuracy';
  if (missed) return 'Miss';
  if (L < 20) return 'Mistake';
  return 'Blunder';
}
function isSacrifice(fen, uci, oppPv) {
  const c = load(fen); const me = c.turn(); const b0 = balance(c, me);
  if (!tryMove(c, uci)) return false;
  const bals = [balance(c, me)];
  for (const u of oppPv.slice(0, 5)) { if (!tryMove(c, u)) break; bals.push(balance(c, me)); }
  // after opponent's reply (index 1) and our next move (index 2), still down >= 2
  if (bals.length >= 3) return b0 - Math.max(bals[1], bals[2]) >= 2;
  if (bals.length === 2) return b0 - bals[1] >= 2 && c.isCheckmate();
  return false;
}

/* ---------- Magician style layer ---------- */
function positionCharacter(fen, lines) {
  const F = features(fen); if (!F) return 'balanced';
  const me = F.turn, op = other(me);
  const sharpKing = F[op].kingDanger >= 22 || F[me].kingDanger >= 22;
  const oppCastle = F.w.castled && F.b.castled && (fOf(F.w.kingSq) >= 6) !== (fOf(F.b.kingSq) >= 6);
  const forcing = F[me].checks.length >= 2;
  const l1 = lines[0], l2 = lines[1];
  const w1 = lineWP(l1), w2 = lineWP(l2);
  const volatile = l2 && Math.abs(w1 - w2) > 6;
  if (sharpKing || oppCastle || (forcing && volatile)) return 'firouzja';
  const cp = l1 && l1.cp != null ? l1.cp : (l1 && l1.mate ? 999 : 0);
  if (cp >= 25 && cp <= 260 && !F[op].enPrise.length && !F[me].enPrise.length && (!l2 || Math.abs(w1 - w2) < 6)) return 'karpov';
  return 'balanced';
}
G.Core = {
  VAL, NAME, LETTER, SIDE, fOf, rOf, sq, other, load, withTurn, pieceList, material, balance, kingSq, att, uciObj, tryMove, toUci, pvSan, lineText, sanOf,
  winPct, lineWP, moveAcc, gameAcc, fmtEval, phaseOf, endgameType, features, detectMotifs, analyseGame, terminalOf, wpOfEval, wp2OfEval,
  positionCharacter, isSacrifice
};
})(typeof window !== 'undefined' ? window : globalThis);
