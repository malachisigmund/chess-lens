/* Chess Lens explainer: the "why" behind a move, in plain words, for a player around 800-1500.
   Pure functions on the board (chess.js + Core): no engine calls here. The caller runs Stockfish and passes in the
   lines; everything said is read off those lines and the board, so it cannot be invented.

   compareMoves(fen, mine, better)  your move and the better one side by side: what each leads to (captures in
                                    order and the net result, pieces chased to bad squares, the kings), the
                                    mechanism that decides it, how big the gap is, and the habit that catches it
   scan(fen)                        what is on the board right now: their threats, your chances, loose pieces, the
                                    kings: the "checks, captures, threats" look before a move
   triggers(fen)                    tactic time or keep-it-simple time, and the signs that say so
   judgeIntent(key, cmp)            was the reason behind the move sound, and where did it go wrong
   GLOSSARY / explainTerm(word)     chess words in plain language

   See COACH-BRIEF.md for why these exist. Each coach (src/coaches.js, lens) decides how to teach the result. */
(function (G) {
'use strict';
const C = G.Core;
const { VAL, NAME, load, tryMove, balance, kingSq, att, other, fOf, rOf, sq, withTurn, features } = C;
const SIDE = { w: 'White', b: 'Black' };
const nm = t => NAME[t];
const art = t => (t === 'p' ? 'a pawn' : 'a ' + NAME[t]);
const the = t => 'the ' + NAME[t];
function between(a, b) {
  const fa = fOf(a), ra = rOf(a), fb = fOf(b), rb = rOf(b);
  if (!(fa === fb || ra === rb || Math.abs(fa - fb) === Math.abs(ra - rb))) return null;
  const df = Math.sign(fb - fa), dr = Math.sign(rb - ra), out = [];
  let f = fa + df, r = ra + dr;
  while (f !== fb || r !== rb) { out.push(sq(f, r)); f += df; r += dr; }
  return out;
}
const SLIDE = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
SLIDE.q = SLIDE.b.concat(SLIDE.r);
// squares a piece on s attacks (sliders stop at the first piece)
function attacksFrom(ch, s) {
  const p = ch.get(s); if (!p) return [];
  const f = fOf(s), r = rOf(s), out = [];
  if (SLIDE[p.type]) {
    for (const [df, dr] of SLIDE[p.type]) { let ff = f + df, rr = r + dr; while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) { const t = sq(ff, rr); out.push(t); if (ch.get(t)) break; ff += df; rr += dr; } }
  } else if (p.type === 'n') {
    for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) { const t = sq(f + df, r + dr); if (t) out.push(t); }
  } else if (p.type === 'p') {
    const d = p.color === 'w' ? 1 : -1; for (const df of [-1, 1]) { const t = sq(f + df, r + d); if (t) out.push(t); }
  } else if (p.type === 'k') {
    for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) if (df || dr) { const t = sq(f + df, r + dr); if (t) out.push(t); }
  }
  return out;
}
// is the piece on s worth taking for side `by`? (undefended, or attacked by something cheaper)
function takeable(ch, s, by) {
  const p = ch.get(s); if (!p || p.type === 'k') return false;
  const a = att(ch, s, by); if (!a.length) return false;
  const def = att(ch, s, p.color).length;
  return !def || Math.min(...a.map(x => VAL[ch.get(x).type])) < VAL[p.type];
}
// a square's quality for a minor piece: on the rim or back home is passive; central and free is active
function squareWord(ch, s) {
  const p = ch.get(s); if (!p) return '';
  const f = fOf(s), r = rOf(s), home = p.color === 'w' ? 0 : 7, second = p.color === 'w' ? 1 : 6;
  const moves = attacksFrom(ch, s).filter(t => { const q = ch.get(t); return !q || q.color !== p.color; }).length;
  if (p.type === 'n' && (f === 0 || f === 7)) return 'out on the edge';
  if ((p.type === 'n' || p.type === 'b') && (r === home || r === second) && moves <= 3) return 'back home, doing little';
  if (moves <= 2) return 'boxed in';
  if (f >= 2 && f <= 5 && r >= 2 && r <= 5 && moves >= 5) return 'on a strong central square';
  return '';
}
const sideWord = (who, me) => who === me ? 'you' : 'they';
const cap = s => !s || /^[a-h](x[a-h])?[1-8]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1); // never capitalise a move: "d5", not "D5"
const lc = s => s ? s.charAt(0).toLowerCase() + s.slice(1) : s;

/* ---- one line, told as a story ----
   Plays `first` then the engine's continuation. Records captures in order (who took what), checks, pieces chased
   (attacked, then moved: to where, and what kind of square), and the net material for the mover at the end. */
function lineStory(fen, first, pv, n) {
  const ch = load(fen); if (!ch) return null;
  const me = ch.turn(), b0 = balance(ch, me);
  const plies = [first].concat(pv || []).slice(0, n || 7);
  const deep = (() => {
    const d = load(fen); const all = [first].concat(pv || []).slice(0, 12); let k = -1, quietNet = 0, quietFen = d.fen(), quietAt = 0;
    for (let i = 0; i < all.length; i++) {
      const b = balance(d, me); const m = tryMove(d, all[i]); if (!m) break;
      if (k < 0 && balance(d, me) !== b && i >= 3) k = i;
      const next = all[i + 1] && load(d.fen()); const nm2 = next && tryMove(next, all[i + 1]);
      if (!m.captured && !(nm2 && nm2.captured)) { quietNet = balance(d, me) - b0; quietFen = d.fen(); quietAt = i; } // a quiet point: no capture now or next
    }
    return { net: quietNet, at: k >= 0 && k <= quietAt ? k : -1, moves: all.slice(0, quietAt + 1), fen: quietFen };
  })();
  const ev = [], caps = [], chased = [];
  let prev = null;
  for (let i = 0; i < plies.length; i++) {
    const who = ch.turn();
    const before = ch.fen();
    const m = tryMove(ch, plies[i]); if (!m) break;
    const e = { i, who, san: m.san, piece: m.piece, from: m.from, to: m.to, captured: m.captured || null, check: /[+#]/.test(m.san), mate: /#/.test(m.san), before };
    // what this move newly attacks (worth taking)
    e.hits = attacksFrom(ch, m.to).filter(t => { const q = ch.get(t); return q && q.color !== who && q.type !== 'k' && takeable(ch, t, who); });
    if (m.captured) caps.push({ who, piece: m.piece, captured: m.captured, sq: m.to, i });
    // a piece that was just attacked moves away: it was chased
    if (prev && prev.hits && prev.hits.includes(m.from) && !m.captured) chased.push({ who, piece: m.piece, from: m.from, to: m.to, by: prev, word: squareWord(ch, m.to), i });
    ev.push(e); prev = e;
  }
  // the story's captures are the forcing sequence near the start (a capture in the first three plies and those
  // that follow it closely); later trades are the engine tidying up, not the point
  let story = [];
  if (caps.length && caps[0].i <= 2) { story = [caps[0]]; for (const c of caps.slice(1)) { if (c.i - story[story.length - 1].i <= 2) story.push(c); else break; } }
  const cut = story.length ? story[story.length - 1].i : -1;
  const chk = load(fen); for (let i = 0; i <= cut; i++) tryMove(chk, plies[i]);
  const net = story.length ? balance(chk, me) - b0 : 0;
  const F = features(ch.fen());
  return { me, ev, caps: story, allCaps: caps, chased, net, deep, end: ch.fen(), F, Fd: features(deep.fen) };
}
function capWords(st) {
  // "you take their queen, they take yours back, you take the knight"
  return st.caps.slice(0, 5).map(c => {
    const you = c.who === st.me;
    return (you ? 'you take their ' : 'they take your ') + nm(c.captured) + (c.piece === 'p' ? ' with a pawn' : '');
  }).join(', ');
}
// material in words a player counts in (pawn 1, piece 3, rook 5, queen 9)
function matSay(n) { n = Math.abs(n); return n >= 9 ? 'a queen\'s worth' : n >= 6 ? 'a rook and more' : n === 5 ? 'a rook\'s worth' : n === 4 ? 'a piece and a pawn' : n === 3 ? 'a piece' : n === 2 ? 'two pawns\' worth' : 'a pawn'; }
function netWords(net) {
  if (!net) return 'material ends up level';
  const w = matSay(net);
  return net > 0 ? 'you come out ' + w + ' up' : 'you come out ' + w + ' down';
}
// a sentence for what a line does, for a player who thinks in plans, not engine numbers
function storyText(st, who) {
  if (!st) return '';
  const bits = [];
  if (st.ev[0] && st.ev[0].mate) return st.ev[0].san + ' is checkmate.';
  if (st.caps.length) bits.push(cap(capWords(st)) + ': ' + netWords(st.net) + (st.deep && st.deep.net !== st.net && Math.abs(st.deep.net - st.net) >= 2 ? ', but by the end of the line ' + netWords(st.deep.net).replace('you come out', 'you are') : '') + '.');
  for (const c of (st.caps.length ? [] : st.chased.filter(c => c.i <= 3)).slice(0, 2)) {
    const mine = c.who === st.me;
    bits.push('After ' + c.by.san + ', ' + (mine ? 'your ' : 'their ') + nm(c.piece) + ' is attacked and has to move, to ' + c.to + (c.word ? ', ' + c.word : '') + '.');
  }
  if (!bits.length) {
    const r = st.ev[1];
    if (r) bits.push('Their best answer is ' + r.san + '.');
  }
  return bits.join(' ');
}

/* ---- the mechanism: what decides the difference ----
   Read off the board after your move and their best reply. Kinds, most decisive first:
   mate, guarded (you moved onto a square they guard), opened (your move opened a line for them: the piece you moved
   was shielding something), discovered (their reply uncovers an attack), fork, hanging (your move left a piece
   unprotected), missed-capture (the better move simply took something), tempo (the better move chases their pieces
   to worse squares), king (the better move keeps your king safer), check-answer (when in check, a king move or a
   capture was better than a block). */
function mechanism(fen, mine, better) {
  const c0 = load(fen); const me = c0.turn(), op = other(me);
  const A = mine.story, B = better.story;
  const a0 = A && A.ev[0], r = A && A.ev[1], b0 = B && B.ev[0];
  const out = [];
  if (!a0) return out;
  const c1 = load(fen); tryMove(c1, mine.uci);
  if (mine.mateAgainst) out.push({ kind: 'mate', text: 'after ' + mine.san + ' they have a forced mate, starting with ' + (r ? r.san : 'a check') });
  // guarded: they take what you just put there, and it costs you (a lost exchange, or a piece worth far more than what it took)
  if (r && r.captured && r.to === a0.to && r.who === op && (A.net < 0 || A.deep.net < 0 || VAL[a0.piece] - (a0.captured ? VAL[a0.captured] : 0) >= 3)) out.push({ kind: 'guarded', sq: a0.to, text: 'the ' + a0.to + ' square is guarded by their ' + nm(r.piece) + ' on ' + r.from + ', so ' + r.san + ' takes your ' + nm(r.captured) });
  if (r && r.who === op && SLIDE[r.piece]) {
    const path = between(r.from, r.to) || [];
    if (path.includes(a0.from)) out.push({ kind: 'opened', piece: a0.piece, from: a0.from, text: 'your ' + nm(a0.piece) + ' on ' + a0.from + ' was standing in the way of their ' + nm(r.piece) + '. Moving it opened the line, and ' + r.san + ' comes straight through' });
  }
  if (r && r.who === op) {
    // discovered: their reply uncovers one of their sliders onto a piece of yours
    const c2 = load(r.before); tryMove(c2, r.from + r.to);
    outer: for (const s0 of SQUARES) {
      const p = c2.get(s0); if (!p || p.color !== op || !SLIDE[p.type] || s0 === r.to) continue;
      for (const t of attacksFrom(c2, s0)) {
        const q = c2.get(t); if (!q || q.color !== me || q.type === 'p' || t === r.to) continue;
        if ((between(s0, t) || []).includes(r.from) && (takeable(c2, t, op) || q.type === 'k')) {
          out.push({ kind: 'discovered', target: q.type, at: t, from: s0, text: 'after ' + mine.san + ', ' + r.san + (r.captured ? ' takes your ' + nm(r.captured) + ' and at the same moment' : '') + ' opens the line from their ' + nm(p.type) + ' on ' + s0 + ' to your ' + nm(q.type) + ' on ' + t + (r.captured ? ': you can\'t deal with both' : '') });
          break outer;
        }
      }
    }
    const c3 = load(r.before); tryMove(c3, r.from + r.to);
    const hit = attacksFrom(c3, r.to).filter(t => { const q = c3.get(t); return q && q.color === me && (q.type === 'k' || (VAL[q.type] >= 3 && takeable(c3, t, op))); });
    if (hit.length >= 2) out.push({ kind: 'fork', text: 'after ' + mine.san + ', ' + r.san + ' attacks ' + hit.slice(0, 2).map(t => 'your ' + nm(c3.get(t).type) + ' on ' + t).join(' and ') + ' at once' });
    if (r.captured && r.to !== a0.to && a0.from !== r.to && !out.some(x => x.kind !== 'mate') && takeable(c0, r.to, op)) {
      const bySq = att(c0, r.to, op).sort((x, y) => VAL[c0.get(x).type] - VAL[c0.get(y).type])[0];
      out.push({ kind: 'ignored', at: r.to, piece: r.captured, text: 'your ' + nm(r.captured) + ' on ' + r.to + ' was already under attack' + (bySq ? ' from their ' + nm(c0.get(bySq).type) + ' on ' + bySq : '') + ', and ' + mine.san + ' did nothing about it: ' + r.san + ' takes it' });
    }
    if (r.captured && !out.some(x => x.kind !== 'mate')) {
      const defBefore = att(c0, r.to, me).length, defAfter = att(c1, r.to, me).length;
      if (defBefore > 0 && defAfter === 0 && a0.to !== r.to) out.push({ kind: 'hanging', text: 'your ' + nm(a0.piece) + ' on ' + a0.from + ' was protecting your ' + nm(r.captured) + ' on ' + r.to + '. After ' + mine.san + ' it is loose, and ' + r.san + ' takes it' });
    }
  }
  if (!out.length && A.caps.length && A.net < 0) out.push({ kind: 'loss', text: 'after ' + mine.san + ': ' + capWords(A) + '. ' + cap(netWords(A.net)) });
  // the damage comes a few moves later: show the line up to the point where material changes hands
  if (!out.length && A.deep.net < 0 && A.deep.net < B.deep.net && A.deep.at > 0 && (mine.cp == null || mine.cp <= -100 || (better.cp != null && better.cp - mine.cp >= 150))) {
    const ln = C.annotateLine(fen, A.deep.moves.slice(0, A.deep.at + 1), A.deep.at + 1);
    out.push({ kind: 'later', text: 'nothing is lost straight away, but the line runs ' + ln + ', and by then you are ' + matSay(A.deep.net) + ' down' });
  }
  // what the better move does about it
  const fix = [];
  const d = out.find(x => x.kind === 'discovered');
  if (d && b0 && b0.from === d.at) fix.push({ kind: 'fix', text: 'with ' + better.san + ' your ' + nm(b0.piece) + ' steps off that line first, so the trick never works' });
  const ig = out.find(x => x.kind === 'ignored');
  if (ig && b0) {
    const cb = load(fen); tryMove(cb, better.uci);
    const q = cb.get(ig.at);
    if (b0.from === ig.at) fix.push({ kind: 'fix', text: 'with ' + better.san + ' you move the ' + nm(ig.piece) + ' out of danger' });
    else if (q && q.color === me && !takeable(cb, ig.at, op)) fix.push({ kind: 'fix', text: 'with ' + better.san + ' you protect the ' + nm(ig.piece) + ' on ' + ig.at });
    else if (b0.hits && b0.hits.some(t => VAL[cb.get(t).type] > VAL[ig.piece]) || /\+/.test(b0.san)) fix.push({ kind: 'fix', text: 'with ' + better.san + ' you answer with a bigger threat of your own, so they have no time to take' });
  }
  if (!fix.length && A.net < 0 && B.net < 0 && B.net > A.net && B.caps.length) fix.push({ kind: 'fix', text: 'with ' + better.san + ' you still lose material, but less: ' + capWords(B) + '. You end up ' + matSay(B.net) + ' down instead of ' + matSay(A.net) });
  const o = out.find(x => x.kind === 'opened');
  if (o && b0 && b0.from !== o.from) fix.push({ kind: 'fix', text: 'playing ' + better.san + ' leaves your ' + nm(o.piece) + ' on ' + o.from + ', still blocking that line' });
  if (b0 && b0.captured && B.net >= 2 && B.net > A.net) fix.push({ kind: 'missed-capture', text: 'with ' + better.san + ' you simply take their ' + nm(b0.captured) + ' first' + (B.caps.length > 1 && B.net > 0 ? ', and after the trades ' + netWords(B.net) : '') });
  const chB = B ? B.chased.filter(c => c.who === op && c.i <= 3) : [];
  if (chB.length && chB[0].i === 1 && !(b0 && b0.captured) && !out.length && B.net >= A.net) {
    const chA = A.chased.filter(c => c.who === op);
    const said = chB.slice(0, 2).map((c, i) => i ? 'then ' + c.by.san + ' sends their ' + (c.piece === chB[0].piece ? 'other ' : '') + nm(c.piece) + ' to ' + c.to + (c.word ? ' (' + c.word + ')' : '') : 'with ' + better.san + ' first, their ' + nm(c.piece) + ' has to go to ' + c.to + (c.word ? ' (' + c.word + ')' : '')).join(', ');
    const alt = chA.length ? '. After ' + mine.san + ', their ' + nm(chA[0].piece) + ' goes to ' + chA[0].to + (chA[0].word ? ' instead, ' + chA[0].word : ' instead') : '';
    fix.push({ kind: 'tempo', text: said + alt, n: chB.length });
  }
  if (c0.inCheck() && b0 && !a0.captured && a0.piece !== 'k' && b0.piece === 'k') fix.push({ kind: 'check-answer', text: 'there are three ways out of a check: move the king, take the checking piece, or block. ' + better.san + ' moves the king, and blocking with ' + mine.san + ' puts a piece on a square where it gets attacked' });
  if (!fix.length && b0 && (/\+/.test(b0.san) || b0.captured) && B.deep.net > A.deep.net) fix.push({ kind: 'fix', text: 'with ' + better.san + ' you start with a forcing move, and the line runs ' + C.annotateLine(fen, B.deep.moves.slice(0, 5), 5) });
  if (A && B && A.F[me].kingDanger - B.F[me].kingDanger >= 12) fix.push({ kind: 'king', text: 'your king ends up much more exposed after ' + mine.san + ' than after ' + better.san });
  // clearing a line: the better move takes one of your pieces out of the way of your own bishop, rook or queen,
  // which then hits one of theirs (at its best with check, so they have no time for it), like ...Ng4+ uncovering a
  // bishop on g7 onto a rook on a1. People rarely look at what a move uncovers behind it.
  if (b0 && !fix.some(f => f.kind === 'missed-capture')) {
    const cb = load(fen);
    if (tryMove(cb, better.uci)) outerC: for (const s0 of SQUARES) {
      const p = cb.get(s0); if (!p || p.color !== me || !SLIDE[p.type] || s0 === b0.to) continue;
      for (const t of attacksFrom(cb, s0)) {
        const q = cb.get(t); if (!q || q.color !== op || q.type === 'k' || VAL[q.type] < 3) continue;
        if ((between(s0, t) || []).includes(b0.from) && (takeable(cb, t, me) || VAL[q.type] > VAL[p.type])) {
          fix.unshift({ kind: 'clearance', text: 'with ' + better.san + ' your ' + nm(b0.piece) + ' gets out of the way of your ' + nm(p.type) + ' on ' + s0 + ', which now hits their ' + nm(q.type) + ' on ' + t + (/\+/.test(b0.san) ? ', and with check, so they have no time to save it' : '') });
          break outerC;
        }
      }
    }
  }
  // knights before bishops, in the opening: when the better move brings out a knight and yours a bishop, the
  // reason is usually flexibility. The knight has one natural square; the bishop's best diagonal depends on what
  // they do, so it can wait. (The human way to read a small engine preference in the opening.)
  if (!out.length && !fix.length && a0 && b0 && b0.piece === 'n' && a0.piece === 'b' && (+fen.split(' ')[5] || 1) <= 10) {
    const home = me === 'w' ? ['b1', 'g1', 'c1', 'f1'] : ['b8', 'g8', 'c8', 'f8'];
    if (home.includes(a0.from) && home.includes(b0.from)) {
      const opts = c0.moves({ square: a0.from, verbose: true }).filter(m => !m.captured && !att(c0, m.to, op).some(x => c0.get(x).type === 'p')).map(m => m.to);
      if (opts.length >= 3) fix.push({ kind: 'flexible', text: 'both moves bring out a piece, but the knight has one natural square (' + b0.to + '), while your bishop could still choose ' + opts.slice(0, 3).join(', ') + '. Play the clear move first and keep the bishop\'s choice until you see what they do' });
    }
  }
  // a piece pulled back when nothing attacked it: a move spent going backwards (worse in the opening, while they
  // are still bringing pieces out), and sometimes it walks into a pin
  const gapCp = (better.cp != null ? better.cp : 0) - (mine.cp != null ? mine.cp : 0);
  if (!out.length && a0 && !a0.captured && 'nbq'.includes(a0.piece) && !/\+/.test(a0.san) && gapCp >= 80 && b0 && b0.from !== a0.from) {
    const back = me === 'w' ? +a0.to[1] < +a0.from[1] : +a0.to[1] > +a0.from[1];
    if (back && !att(c0, a0.from, op).length) {
      const home = op === 'w' ? ['b1', 'g1', 'c1', 'f1'] : ['b8', 'g8', 'c8', 'f8'];
      const undev = home.filter(h => { const q = c0.get(h); return q && q.color === op && (q.type === 'n' || q.type === 'b'); }).length;
      let pin = '';
      if (r && r.who === op) { const c2 = load(c1.fen()); if (tryMove(c2, r.from + r.to)) { const pn = C.pinAt(c2, r.to); if (pn && pn.pinned.sq === a0.to) pin = ', and after ' + r.san + ' it is pinned to your ' + nm(pn.behind.type); } }
      // only where losing the move is the point: the opening while they are still developing, or a retreat into a pin
      // (later on, a knight going back is often just a regrouping, and calling it wasted would be a guess)
      const opening = (+fen.split(' ')[5] || 1) <= 12 && undev >= 1;
      if (opening || pin) out.push({ kind: 'retreat', opening, text: 'your ' + nm(a0.piece) + ' on ' + a0.from + ' was not under attack, so ' + mine.san + ' spends a move going backwards' + (opening && undev >= 2 ? ' while they still have pieces to bring out' : '') + pin });
    }
  }
  if (b0 && b0.piece === 'p' && !b0.captured && !fix.some(f => f.kind !== 'position')) {
    const cb = load(fen); tryMove(cb, better.uci); const pt = C.pawnThreat(cb, b0.to);
    if (pt) fix.push({ kind: 'threat', text: (out.some(o => o.kind === 'retreat') ? 'with ' + better.san + ' your ' + nm(a0.piece) + ' stays on ' + a0.from + ', and you threaten ' : 'with ' + better.san + ' you threaten ') + pt.push + ' next, which would hit their ' + nm(pt.target.type) + ' on ' + pt.target.sq + ': they have to spend time on it' });
  }
  // no material in it: the difference is in the position the two lines leave
  if (!out.length && !fix.length && A.deep.net === B.deep.net) {
    const fa = A.Fd[me], fb = B.Fd[me], oa = A.Fd[op], ob = B.Fd[op], bits = [];
    if (fa.kingDanger - fb.kingDanger >= 10) bits.push('your king is more exposed');
    if (oa.mobility - ob.mobility >= 8) bits.push('their pieces get much more room');
    if (fb.mobility - fa.mobility >= 8) bits.push('your pieces have less room');
    const weak = f => f.pawns.isolated.length + f.pawns.doubled.length + f.pawns.backward.length;
    if (weak(fa) - weak(fb) >= 1) bits.push('your pawns end up weaker');
    if (oa.pawns.passed.length > ob.pawns.passed.length) bits.push('they get a passed pawn');
    if (bits.length) fix.push({ kind: 'position', text: 'no material changes hands. The difference is the position it leaves: after ' + mine.san + ', ' + bits.join(', ') });
  }
  return out.concat(fix);
}
const SQUARES = 'abcdefgh'.split('').flatMap(f => [1, 2, 3, 4, 5, 6, 7, 8].map(n => f + n));

/* ---- the gap, in words a player can feel ---- */
function gapWords(cpA, cpB) {
  // cp from the mover's point of view, after each move
  const d = (cpB - cpA) / 100;
  if (d >= 8) return 'about a queen\'s worth';
  if (d >= 4.5) return 'about a rook\'s worth';
  if (d >= 2.5) return 'about a piece\'s worth';
  if (d >= 1.5) return 'about two pawns\' worth';
  if (d >= 0.8) return 'about a pawn\'s worth';
  return 'a small edge';
}
function stateWords(cp) {
  if (cp >= 300) return 'winning';
  if (cp >= 150) return 'clearly better';
  if (cp >= 60) return 'a little better';
  if (cp > -60) return 'about equal';
  if (cp > -150) return 'a little worse';
  if (cp > -300) return 'clearly worse';
  return 'losing';
}

/* ---- habits, worded two ways: for players who go by feel (pattern) and for players who calculate (line) ---- */
const HABITS = {
  pin: { pattern: 'Before you leave a piece on a line with your king or queen, look down that line for their bishops, rooks and queen.', line: 'Add pins to your blunder check: for every line through your king or queen, who stands on it?' },
  skewer: { pattern: 'Keep your king and queen off lines that end in another of your pieces.', line: 'Before moving a big piece onto a line, check what stands behind it and who can reach that line.' },
  trapped: { pattern: 'Before you send a piece forward, make sure it has a way back.', line: 'For a piece going deep, count its safe retreats after their best reply.' },
  'missed-tactic': { pattern: 'Look at their loose pieces and lined-up pieces before your quiet plan.', line: 'Every move, list your checks, captures and threats first, and play each forward two moves.' },
  'missed-mate': { pattern: 'Every move, look at your checks first: one of them may end the game.', line: 'Every move, calculate your checks to the end before anything else.' },
  prepares: { pattern: 'Think of the move you want next, then make it possible.', line: 'Find your ideal next move, then the move that prepares it.' },
  principle: { pattern: 'When nothing tactical is going on, ask what each move does for your pieces and pawns in the long run.', line: 'When no tactic decides, compare the positions both moves leave.' },
  'principle-mine': { pattern: 'When nothing tactical is going on, ask what each move does for your pieces and pawns in the long run.', line: 'When no tactic decides, compare the positions both moves leave.' },
  plan: { pattern: 'When no tactic decides, pick the plan, then the move.', line: 'Play the engine\'s line through on a board and say what each of your moves is for.' },
  clearance: { pattern: 'When a long-range piece of yours is blocked by your own piece, look for a move of the blocker that comes with a threat.', line: 'Add "what does this move uncover?" to your candidate check.' },
  flexible: { pattern: 'In the opening, play the move you are sure of first, and keep the choices you are not sure of for later.', line: 'In the opening, put off the decision you have most options for.' },
  retreat: { pattern: 'Before pulling a piece back, check it is really attacked. If it is not, use the move to bring another piece in.', line: 'Before a retreat, calculate what they actually threaten against that piece; if nothing, spend the move on a piece that is not playing yet.' },
  threat: { pattern: 'Look for pawn moves that threaten to hit their pieces: they gain space and time together.', line: 'Put quiet moves that prepare a threat on your candidate list, not only captures and checks.' },
  later: { pattern: 'When a move feels fine, picture two moves further: where could your pieces get trapped or overloaded?', line: 'Calculate one move deeper than feels necessary before a move that looks safe.' },
  position: { pattern: 'When nothing is hanging, choose the move that leaves your pieces happier and your king safer.', line: 'When no tactic decides, compare the positions each candidate leaves: king safety, pawns, piece activity.' },
  ignored: { pattern: 'Before every move, look at what of yours is attacked right now. Save it, defend it, or have a bigger threat ready.', line: 'Start every move by listing their captures in the current position; answer them before your own plan.' },
  opened: { pattern: 'Before you move a piece, glance at what it is doing where it stands: what it shields and what it guards.', line: 'Before you move a piece, list its jobs where it stands (lines it blocks, pieces it guards) and check what happens to each.' },
  hanging: { pattern: 'Before you move a piece, glance at what it is doing where it stands: what it shields and what it guards.', line: 'Before you move a piece, list its jobs where it stands (lines it blocks, pieces it guards) and check what happens to each.' },
  discovered: { pattern: 'Before a "safe" move, give it three seconds: what can they take, and does taking open a line onto something of yours?', line: 'Before a quiet move, calculate their captures first, especially captures that also open a line for another of their pieces.' },
  guarded: { pattern: 'Before you capture or give check, look at who guards that square.', line: 'Before you capture or check, count the square: their guards against your follow-ups.' },
  fork: { pattern: 'Look at the squares their knights and queen can reach: if one hits two of your pieces, fix it first.', line: 'For each of their checks and knight jumps, ask: does it hit two things? Calculate those first.' },
  mate: { pattern: 'Every move, check their checks.', line: 'Every move, calculate their checks to the end before anything else.' },
  'missed-capture': { pattern: 'Look at what you can take first. The simplest move is often the tactic.', line: 'Start your candidate list with captures that win material, and check them before anything clever.' },
  tempo: { pattern: 'When two moves both attack something, play first the one that leaves their piece the worse square.', line: 'When two attacking moves are possible, compare where their piece has to go after each, and play the one that leaves them worse.' },
  king: { pattern: 'When your king feels drafty, close the doors before you start anything.', line: 'Count attackers and defenders around your king before committing to a plan elsewhere.' },
  'check-answer': { pattern: 'In check, look at all three ways out (move, take, block) before you choose.', line: 'In check, list every answer (king moves, captures, blocks) before you calculate any of them.' },
  loss: { pattern: 'Before every move, check their checks, captures and threats.', line: 'Before every move, calculate their checks, captures and threats first.' }
};
function habitFor(kind, think) { const h = HABITS[kind] || HABITS.loss; return h[think === 'line' ? 'line' : 'pattern']; }

/* ---- verified claims as lesson entries ----
   Each claim from the reasoner becomes one entry the lesson card can show. The entry's kind picks the habit and
   the cue (what to notice next time); its text is the claim itself, which has been checked on the board. */
const PROBLEM_KINDS = ['mate', 'guarded', 'opened', 'discovered', 'fork', 'ignored', 'hanging', 'loss', 'later', 'position', 'retreat', 'pin', 'skewer', 'trapped', 'principle-mine'];
const ANSWER_KINDS = ['fix', 'missed-capture', 'missed-tactic', 'missed-mate', 'tempo', 'check-answer', 'king', 'threat', 'clearance', 'flexible', 'principle', 'prepares'];
function mechFromClaims(u) {
  // most decisive first, the same order the reasoner uses to pick its key point
  const ORDER = ['allows-mate', 'mate-available', 'refutation', 'wins', 'ignored', 'cause', 'stops', 'meets-threat', 'principle', 'prepares', 'threat', 'position', 'plan'];
  const out = [], cs = C.voiced(u).slice().sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const cause = cs.find(c => c.kind === 'cause' || c.kind === 'ignored');
  const strip = t => t.replace(/\.\s*$/, '');
  for (const c of cs) {
    if (c.kind === 'takes' || c.kind === 'cause' || c.kind === 'ignored' && c !== cause) continue;
    let kind = null;
    if (c.kind === 'allows-mate') kind = 'mate';
    else if (c.kind === 'refutation') kind = (cause && cause.habit) || c.habit || 'loss';
    else if (c.kind === 'ignored') kind = 'ignored';
    else if (c.kind === 'mate-available') kind = 'missed-mate';
    else if (c.kind === 'wins') kind = c.habit;
    else if (c.kind === 'stops' || c.kind === 'meets-threat') kind = 'fix';
    else if (c.kind === 'prepares') kind = 'prepares';
    else if (c.kind === 'threat' && c.about === 'better') kind = 'threat';
    else if (c.kind === 'principle') kind = c.about === 'mine' ? 'principle-mine' : 'principle';
    else if (c.kind === 'position') kind = c.about === 'mine' ? 'position' : 'principle';
    else if (c.kind === 'plan') kind = 'plan';
    if (!kind) continue;
    const text = strip(c.say) + (c.kind === 'refutation' && cause ? '. ' + strip(cause.say) : '');
    out.push({ kind, text, claim: c.id, teach: c.teach, card: c.card, src: c.src, motif: c.motif, honest: c.honest });
  }
  return out;
}
/* ---- compareMoves ----
   mine/better: { uci, pv (engine continuation after the move), cp (mover POV after the move), mate (mover POV) } */
function compareMoves(fen, mine, better, opts) {
  opts = opts || {};
  const ch = load(fen); if (!ch) return null;
  const me = ch.turn();
  const sanOf = u => C.sanOf(fen, u);
  const A = { uci: mine.uci, san: sanOf(mine.uci), cp: mine.cp, mateAgainst: mine.mate != null && mine.mate < 0 }, B = { uci: better.uci, san: sanOf(better.uci), cp: better.cp };
  A.story = lineStory(fen, mine.uci, mine.pv, opts.plies || 7);
  B.story = lineStory(fen, better.uci, better.pv, opts.plies || 7);
  A.line = C.annotateLine(fen, [mine.uci].concat(mine.pv || []), 5);
  B.line = C.annotateLine(fen, [better.uci].concat(better.pv || []), 5);
  A.text = storyText(A.story); B.text = storyText(B.story);
  // a material gain that is less than the better move wins: say 'only', so the reader sees why it still cost
  if (A.story && B.story && A.story.net > 0 && B.story.net > A.story.net) A.text = A.text.replace('you come out ' + matSay(A.story.net) + ' up', 'you come out only ' + matSay(A.story.net) + ' up');
  // the reasons come from the reasoner (src/reason.js): played out, tested against the better move, and checked
  // for their cause. The old label reader is kept only for the in-check lesson (three ways out of check).
  const u = opts.u || (C.understand ? C.understand(fen, mine, better) : null);
  const mech = u ? mechFromClaims(u).concat(mechanism(fen, A, B).filter(m => m.kind === 'check-answer')) : mechanism(fen, A, B);
  const problem = mech.find(m => PROBLEM_KINDS.includes(m.kind));
  const answer = mech.find(m => ANSWER_KINDS.includes(m.kind));
  const cpA = A.cp != null ? A.cp : 0, cpB = B.cp != null ? B.cp : 0;
  const gap = { words: gapWords(cpA, cpB), pawns: Math.round((cpB - cpA) / 10) / 10, after: { mine: stateWords(cpA), better: stateWords(cpB) } };
  // in check, the three ways out is the lesson about how to think, so it joins the reason whenever it applies
  const how = mech.find(m => m.kind === 'check-answer' && m !== answer);
  // with verified claims, the old line stories (which count material at an arbitrary depth) would only contradict them
  if (u && C.voiced(u).some(c => c.about === 'mine' && c.kind !== 'takes')) A.text = '';
  if (u && C.voiced(u).some(c => c.about === 'better')) B.text = '';
  const why = [problem, answer, how].filter(Boolean).map(m => cap(m.text) + '.').join(' ');
  // a free capture you missed is the main lesson even when your move also had a flaw: take first
  const keyKind = answer && answer.kind === 'missed-capture' ? 'missed-capture' : (problem && problem.kind) || (answer && answer.kind) || 'loss';
  const second = keyKind === 'missed-capture' && problem ? problem.kind : null;
  const T = triggers(fen);
  // judge tactic-or-simple from what actually happened in the lines, not from loose signals
  const forcing = b => b && (b.captured || /\+|#/.test(b.san));
  if (T.verdict === 'tactic' && !(forcing(B.story.ev[0]) && (B.story.net >= 1 || B.story.deep.net >= 2))) { T.verdict = T.danger.length ? 'careful' : 'none'; T.say = T.danger.length ? 'Deal with their threat first: ' + T.danger.join('; ') + '.' : ''; }
  if (T.verdict === 'quiet') { T.verdict = 'none'; T.say = ''; }
  // the scan sees one move ahead; the engine line sees the trick. If their reply punishes the move, it was a moment for care.
  if (answer && answer.kind === 'missed-capture') { T.verdict = 'tactic'; T.say = 'This was a moment for a tactic, and a simple one: ' + B.san + ' takes what is there.' + (T.danger.length ? ' Their threat was real (' + T.danger[0] + '), but taking first is stronger.' : ''); }
  else if (problem && T.verdict !== 'careful' && ['mate', 'opened', 'discovered', 'fork', 'hanging', 'guarded', 'ignored'].includes(problem.kind)) { T.verdict = 'careful'; T.say = 'Before playing, their reply was the thing to find: ' + problem.text + '.'; }
  const kinds = mech.map(m => m.kind);
  const card = mech.find(m => m.kind === 'principle' && m.teach);
  const hb = t => card && keyKind === 'principle' ? card.teach[t] : [habitFor(t === 'line' && kinds.includes('check-answer') ? 'check-answer' : keyKind, t)].concat(second ? [habitFor(second, t)] : []).join(' And: ' );
  return { fen, side: me, mine: A, better: B, mech, kinds, key: keyKind, why, gap, triggers: T, habit: { pattern: hb('pattern'), line: hb('line') }, u };
}

// the same, with the engine experiments run first (does their trick still work after the better move?), so claims
// that only the engine can settle are confirmed or dropped before anything is said
async function compareMovesAsync(fen, mine, better, engine, opts) {
  opts = Object.assign({}, opts || {});
  if (C.understand) { const u = C.understand(fen, mine, better); if (u && engine && C.confirm) { try { await C.confirm(u, engine); } catch (e) { } } opts.u = u; }
  return compareMoves(fen, mine, better, opts);
}
/* ---- what a capture really wins: the capture, then the best recaptures for both sides (each side may stop
   capturing when that suits it). Catches captures that also uncover an attack, like ...Nxc3 opening a bishop. ---- */
function qs(ch, depth) {
  if (depth <= 0) return 0;
  let best = 0;
  const caps = ch.moves({ verbose: true }).filter(m => m.captured).sort((a, b) => VAL[b.captured] - VAL[a.captured]);
  for (const m of caps) {
    const v = VAL[m.captured] + (m.promotion ? VAL[m.promotion] - 1 : 0);
    if (v <= best) continue;
    ch.move(m); const r = v - qs(ch, depth - 1); ch.undo();
    if (r > best) best = r;
  }
  return best;
}
function captureGains(fen) {
  const ch = load(fen); if (!ch) return [];
  const out = [];
  for (const m of ch.moves({ verbose: true })) {
    if (!m.captured && !/#/.test(m.san)) continue;
    ch.move(m);
    const g = ch.isCheckmate() ? 100 : (m.captured ? VAL[m.captured] : 0) - qs(ch, 3);
    ch.undo();
    if (g >= 1) out.push({ san: m.san, piece: m.piece, captured: m.captured, at: m.to, gain: g });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

/* ---- scan: what is on the board right now, for the side to move ---- */
function scan(fen) {
  const ch = load(fen); if (!ch) return null;
  const me = ch.turn(), op = other(me);
  const F = features(fen);
  // their threats: what they could do if it were their move
  // (as if you passed: what would they win? Not when you are in check: then answering the check comes first)
  const t = ch.inCheck() ? null : load(withTurn(fen, op));
  const their = t ? t.moves({ verbose: true }) : [];
  // what they could win, with the exchanges played out the same way the reasoner plays them (one measure, one number)
  const asCaps = T => T ? T.mates.map(x => ({ san: x.san, piece: x.m.piece, captured: x.m.captured, at: x.m.to, gain: 100 })).concat(T.wins.map(x => ({ san: x.san, piece: x.m.piece, captured: x.m.captured, at: x.m.to, gain: x.g }))) : [];
  const theirCaps = t ? (C.threats ? asCaps(C.threats(fen, op)) : captureGains(withTurn(fen, op))) : [];
  const theirChecks = their.filter(m => /\+|#/.test(m.san)).map(m => m.san);
  const theirMates = their.filter(m => /#/.test(m.san)).map(m => m.san);
  const mine = ch.moves({ verbose: true });
  const myCaps = C.threats && !ch.inCheck() ? asCaps(C.threats(fen, me)) : captureGains(fen);
  const myChecks = mine.filter(m => /\+|#/.test(m.san)).map(m => m.san);
  const looseMine = F[me].loose.map(s => ({ s, type: ch.get(s).type })), looseHis = F[op].loose.map(s => ({ s, type: ch.get(s).type }));
  const kingMe = kingWords(F, me), kingHim = kingWords(F, op);
  return { me, op, theirCaps, theirChecks, theirMates, myCaps, myChecks, looseMine, looseHis, kingMe, kingHim, F };
}
function kingWords(F, c) {
  const f = F[c];
  if (f.kingDanger >= 30) return { safe: false, text: 'in real danger' + (f.openNearKing.length ? ' (' + f.openNearKing[0] + ' next to it)' : '') };
  if (!f.castled && F.fullmove > 10 && f.kingDanger >= 12) return { safe: false, text: 'still in the middle, with lines opening' };
  if (f.kingDanger >= 18) return { safe: false, text: 'a little drafty' };
  return { safe: true, text: f.castled ? 'safe, castled' : 'safe for now' };
}
function scanText(S, opts) {
  opts = opts || {};
  const bits = [];
  if (S.theirMates.length) bits.push('They threaten mate with ' + S.theirMates[0] + '.');
  if (S.theirCaps.length) bits.push('They threaten ' + S.theirCaps[0].san + ', which ' + (S.theirCaps[0].gain >= 100 ? 'is mate' : 'wins ' + matSay(Math.min(9, S.theirCaps[0].gain))) + (S.theirCaps[0].captured && S.theirCaps[0].gain < VAL[S.theirCaps[0].captured] ? '' : '') + '.');
  else bits.push('They have no captures that win anything right now.');
  if (S.theirChecks.length && !S.theirMates.length) bits.push('They have ' + (S.theirChecks.length === 1 ? 'a check: ' + S.theirChecks[0] : S.theirChecks.length + ' checks, e.g. ' + S.theirChecks[0]) + '.');
  bits.push('Your king is ' + S.kingMe.text + '.');
  if (opts.mine) {
    if (S.myCaps.length) bits.push('You can win ' + matSay(Math.min(9, S.myCaps[0].gain)) + ': ' + S.myCaps[0].san + '.');
    if (S.looseHis.length) bits.push('Their ' + nm(S.looseHis[0].type) + ' on ' + S.looseHis[0].s + ' has no defender.');
  }
  return bits.join(' ');
}

/* ---- triggers: is this a moment for tactics, or for keeping it simple? ---- */
function triggers(fen) {
  const S = scan(fen); if (!S) return null;
  const sig = [];
  if (S.myCaps.length) sig.push({ k: 'capture', t: 'you can win ' + matSay(Math.min(9, S.myCaps[0].gain)) + ' with ' + S.myCaps[0].san, gain: S.myCaps[0].gain });
  if (S.looseHis.length) sig.push({ k: 'loose', t: 'their ' + nm(S.looseHis[0].type) + ' on ' + S.looseHis[0].s + ' has no defender' });
  if (!S.kingHim.safe) sig.push({ k: 'king', t: 'their king is ' + S.kingHim.text });
  if (S.myChecks.length) sig.push({ k: 'check', t: 'you have ' + (S.myChecks.length === 1 ? 'a check (' + S.myChecks[0] + ')' : S.myChecks.length + ' checks') });
  const danger = [];
  if (S.theirMates.length) danger.push('they threaten mate (' + S.theirMates[0] + ')');
  if (S.theirCaps.length) danger.push('they threaten ' + S.theirCaps.slice(0, 2).map(x => x.san + ' (' + matSay(Math.min(9, x.gain)) + ')').join(' and '));
  if (!S.kingMe.safe) danger.push('your king is ' + S.kingMe.text);
  const ahead = S.F[S.me].material - S.F[S.op].material;
  let verdict;
  const myBest = S.myCaps.length ? S.myCaps[0].gain : 0, hisBest = S.theirCaps.length ? S.theirCaps[0].gain : 0;
  if (myBest >= 2 && myBest >= hisBest - 1) verdict = 'tactic'; // it is your move: the first bite usually beats defending
  else if (danger.length) verdict = 'careful';
  else if (sig.some(x => x.k === 'capture') || sig.length >= 2) verdict = 'tactic';
  else if (ahead >= 2) verdict = 'simple';
  else verdict = 'quiet';
  const say = {
    careful: 'Deal with their threat first: ' + danger.join('; ') + '.',
    tactic: 'This is a moment for a tactic: ' + sig.map(x => x.t).join('; ') + '.' + (danger.length ? ' They have a threat too (' + danger[0] + '), but taking first is stronger.' : '') + (sig.some(x => x.k === 'capture') ? ' Keeping it simple here means taking what is there.' : ''),
    simple: 'You are ahead and nothing of yours is under fire: keep it simple, trade pieces and stay safe.',
    quiet: 'Nothing is loose and both kings are safe: no tactic to look for. Improve your worst piece instead.'
  }[verdict];
  return { verdict, signals: sig, danger, say, S };
}

/* ---- the reason the player had, judged against what happened ---- */
const INTENTS = [
  { key: 'safety', label: 'Keep my king safe' },
  { key: 'attack', label: 'Attack' },
  { key: 'material', label: 'Win material' },
  { key: 'save', label: 'Save a piece' },
  { key: 'develop', label: 'Get my pieces out' },
  { key: 'push', label: 'Gain space / push' },
  { key: 'trade', label: 'Trade pieces off' },
  { key: 'unsure', label: 'Not sure, it looked natural' },
  { key: 'missed', label: 'I didn\'t see their move' }
];
// which reasons fit the move that was played (so the choices make sense for that move)
function intentChoices(fen, uci) {
  const ch = load(fen); const m = ch && tryMove(load(fen), uci); if (!m) return INTENTS.slice(-2);
  const keys = new Set(['unsure', 'missed']);
  if (/O-O/.test(m.san) || m.piece === 'k') keys.add('safety');
  if (m.captured) { keys.add('material'); keys.add('trade'); }
  if (/\+/.test(m.san)) keys.add('attack');
  if (m.piece === 'p' && !m.captured) keys.add('push');
  if ((m.piece === 'n' || m.piece === 'b') && (m.from[1] === '1' || m.from[1] === '8')) keys.add('develop');
  const F = features(fen);
  if (F && F[m.color].enPrise.some(x => x.s === m.from)) keys.add('save');
  if (F) { const c1 = load(fen); tryMove(c1, uci); const F1 = features(c1.fen()); if (F1[other(m.color)].kingHits > F[other(m.color)].kingHits || F1[other(m.color)].enPrise.length > F[other(m.color)].enPrise.length) keys.add('attack'); }
  if (keys.size < 5) { keys.add('develop'); keys.add('attack'); }
  return INTENTS.filter(x => keys.has(x.key));
}
// The coach's answer to the reason they gave. Every sentence has to be true for this move and this position: no
// castling talk unless they castled, no "a piece falls" unless one does, no "it needed saving" unless it was attacked.
function judgeIntent(key, cmp, tone) {
  if (!cmp) return '';
  const warm = tone === 'warm';
  const k = cmp.key, b = cmp.better.san, a = cmp.mine.san;
  const mv = tryMove(load(cmp.fen), cmp.mine.uci);
  const kingMove = mv && (/O-O/.test(mv.san) || mv.piece === 'k');
  const v = cmp.triggers ? cmp.triggers.verdict : 'none';
  const problem = cmp.mech.find(m => FAMILY[m.kind] === 'danger' && m.kind !== 'fix' || m.kind === 'later' || m.kind === 'retreat');
  const falls = problem && ['guarded', 'ignored', 'hanging', 'fork', 'discovered', 'opened', 'loss', 'later'].includes(problem.kind);
  // what decided this moment, in a clause that is true here
  const tail = v === 'careful' ? 'their threat came first' + (falls ? ', and a piece falls if you look away' : '')
    : v === 'tactic' ? 'there was a tactic on the board first'
    : v === 'simple' ? 'you were ahead and could keep it simple'
    : problem && problem.kind === 'retreat' ? 'nothing was attacking that ' + nm(mv.piece) + ', so the move cost time'
    : falls ? problem.text
    : b + ' was the stronger move, and the card shows why';
  const here = 'Here, ' + tail + '.';
  const wasAttacked = mv && att(load(cmp.fen), mv.from, other(mv.color)).length > 0;
  switch (key) {
    case 'safety':
      if (k === 'king') return 'You were right to think about your king; ' + b + ' just does it better.';
      if (kingMove) return (warm ? 'Worried about your king: I know that feeling, and it is a good instinct. But fear is a signal to look around, not an order to castle. ' : 'Wanting your king safe was a fair idea, and castling is usually right. ') + here;
      return (warm ? 'Thinking about your king is a good instinct. ' : 'King safety is always worth a thought. ') + 'But ' + a + ' was not about the king, and ' + tail + '.';
    case 'attack': return k === 'king' || k === 'mate' ? 'Attacking was the idea, but your own king was the weak one here.' : 'Going for their king is not wrong in itself. ' + here;
    case 'material': return k === 'guarded' ? 'Taking material is a good instinct, but this one was not free: ' + cmp.mech[0].text + '.' : k === 'missed-capture' ? 'Right idea, wrong piece: ' + b + ' was the capture that wins.' : 'Winning material was the plan; ' + b + ' does it with less risk.';
    case 'save':
      if (mv && !wasAttacked) return 'It was safe where it stood: nothing was attacking your ' + nm(mv.piece) + ' on ' + mv.from + ', so it didn\'t need saving yet. When you think a piece is in danger, name the move that would take it.';
      return mv && cmp.better.uci.slice(0, 2) === mv.from ? 'Saving it was right; ' + b + ' is the better square.' : 'It was under attack, but ' + b + ' deals with that in a better way.';
    case 'develop': return problem && problem.kind === 'retreat' ? 'Getting your pieces working is the right principle, but ' + a + ' moves a piece that was already out, and backwards.' : v === 'none' ? 'Getting pieces out is the right principle; here ' + b + ' does more.' : 'Getting pieces out is the right principle, but ' + tail + ', so principles had to wait one move.';
    case 'push': return k === 'tempo' ? 'Pushing was the right idea; the order was the problem. Playing ' + b + ' first sends their piece to a worse square.' : 'Pushing for space is a good idea in itself. ' + here;
    case 'trade': return 'Trading was a reasonable idea, but ' + b + ' gets more out of the position.';
    case 'missed': return (warm ? 'Honest answer, and it stings, I know. ' : '') + 'That is the most common reason, and the fixable one: it is a scanning habit, not a talent problem.';
    case 'own': return 'Thanks, that helps me see what you were looking at. ' + here;
    default: return (warm ? 'Playing on feel is fine; it is how you play. ' : '') + 'When a move just looks natural, that is the moment to run your scan before you play it.';
  }
}

/* ---- what each style values, and what that changes in the coaching ----
   A style's values are its layer's weights over the move intents (attack, initiative, risk, prophylaxis,
   structure, space, activity, simplify, safety, tension). A move's fit to a style is those weights applied to the
   move's intents; because fit is heavy-tailed and scaled differently per style, a move is "in style" when it is in
   that style's top quarter (STYLE_Q: 25th/75th/90th percentile of fit over 2,273 moves: the candidates of 62
   test positions and every move of 25 games around 900). The facts never change with style; what changes is
   which moments are worth a lesson, the cure for a mistake, and what counts as playing well. */
const STYLE_Q = { anaconda: [-0.52, 0.5, 1.05], artist: [-0.54, 0.64, 1.49], assassin: [-0.46, 0.56, 1.61], caveman: [-0.61, 0.7, 1.41], grappler: [-0.27, 0.42, 2.01], inventor: [-0.34, 0.6, 1.62], jester: [-0.43, 0.28, 0.84], machine: [-0.37, 0.67, 2.05], madscientist: [-0.41, 0.28, 0.82], magician: [-0.21, 0.4, 1.31], mastermind: [-0.46, 0.73, 1.75], professor: [-0.58, 0.53, 1.61], romantic: [-0.5, 0.49, 1.11], swindler: [-0.31, 0.67, 1.98], technician: [-0.52, 0.8, 2.09], wildcard: [-0.39, 0.57, 1.43] };
const VALUE = { attack: 'going for their king', initiative: 'keeping the initiative', risk: 'taking a calculated risk', prophylaxis: 'stopping their idea first', structure: 'improving your pawn structure', space: 'gaining space', activity: 'making a piece more active', simplify: 'trading into a position you control', safety: 'keeping everything protected', tension: 'keeping the tension' };
// what a style values most: its largest weight (the cures are written for these)
function styleValues(layerId) { const L = C.layerFor && C.layerFor(layerId); return L ? Object.entries(L.w).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([d]) => d) : []; }
function styleFit(fen, uci, layerId, F0) {
  const L = C.layerFor && C.layerFor(layerId); if (!L || !uci) return null;
  const it = C.intents(fen, uci, F0 || C.features(fen)); if (!it) return null;
  // top: which of the style's three main values the move expresses most (none if it expresses none of them)
  const z = C.zIntent(it.x), main = styleValues(layerId).slice(0, 3); let fit = 0, top = null, topV = 0;
  for (const d of C.DIMS) { const v = (L.w[d] || 0) * z[d]; fit += v; if (main.includes(d) && v > topV) { topV = v; top = d; } }
  const q = STYLE_Q[layerId] || [-0.3, 0.45, 1.2];
  return { fit, top, level: fit >= q[2] ? 'strong' : fit >= q[1] ? 'in' : fit <= q[0] ? 'against' : 'neutral', q };
}
// The cure for a mistake, in the style's own terms: how a player who values X stops this kind of mistake while
// staying true to X. By the style's main value and the mistake's family (FAMILY).
const CURE = {
  initiative: {
    danger: 'Keep the initiative, but pay for it with time, not material: before each forcing move, check what it leaves loose. The move that keeps the pressure and leaves nothing hanging is the one you want.',
    order: 'Your strength is making them react. Play the move that forces a reply first and the improving move second, and they never get a free move.',
    time: 'A retreat hands the initiative back. If nothing is attacking the piece, find the move that makes them answer you instead.',
    position: 'When nothing forcing works yet, prepare it: the move that brings one more piece toward the action keeps your initiative alive for the next move.',
    chance: 'Pressure wins material too: when they leave something loose, take it first and keep pressing after.',
    check: 'Out of check, pick the answer that lets you hit back next move, not the one that only survives.',
    king: 'Your pressure needs a safe base: one move for your king now buys you ten moves of initiative later.' },
  attack: {
    danger: 'Attack with everything defended: before you go forward, count what you leave behind. A loose piece is where their counterattack starts.',
    order: 'Bring the pieces first, then strike: an attack with one more attacker than they have defenders works, one short fails.',
    time: 'Every move backwards is a move off the attack. If nothing hits the piece, use the move to bring another attacker.',
    position: 'No attack yet? Point your pieces at their king now: attacks are won in the moves before they start.',
    chance: 'Material wins attacks too: take what is free first, then go for the king with more pieces than they have.',
    check: 'Out of check, choose the answer that keeps your attackers where they are.',
    king: 'Attackers forget their own king. Before you push forward, check that one check of theirs does not stop everything.' },
  activity: {
    danger: 'An active piece is only worth it if it is safe: before you put a piece on a strong square, check who can take it there.',
    order: 'Activate in the right order: first the move that improves a piece and gains time, then the rest.',
    time: 'Your pieces want to be active. Pulling back a piece nothing attacks makes it passive for nothing: improve your worst piece instead.',
    position: 'Find your worst piece and give it a job: that is usually the move here.',
    chance: 'Active pieces create chances; take them. When their piece is loose, the active move is often simply the capture.',
    check: 'Out of check, pick the answer that keeps your pieces active, not the one that buries them.',
    king: 'Let your pieces be active, not your king: keep it safe while the pieces do the work.' },
  prophylaxis: {
    danger: 'Your question, "what do they want?", covers this one: ask it before every move, starting with "what can they take next?"',
    order: 'Prevent first, then play your idea, except when your idea forces them to react: then it comes first.',
    time: 'A retreat is good prophylaxis only when it stops something. If it stops nothing, it is a lost move: check what their next move would be.',
    position: 'Ask what they want to do here, and play the move that stops it while improving a piece.',
    chance: 'Prevention is not only defence: when their last move left something loose, the best prevention is taking it.',
    check: 'Out of check, choose the answer that leaves them the fewest good follow-ups.',
    king: 'You see their plans early: their attack on your king is the first plan to look for.' },
  safety: {
    danger: 'Your safety instinct is right, so make it complete: every move, check that every piece is protected or untouchable, not only the one you moved.',
    order: 'Safe moves can still lose time: of two safe moves, the one that forces a reply comes first.',
    time: 'Safety is not retreating: if nothing attacks the piece, it is already safe where it stands.',
    position: 'When everything is safe, the next step is improvement: find the safe move that makes a piece better.',
    chance: 'Taking free material is the safest move there is: check every move what they left unprotected.',
    check: 'Out of check, the safest answer is usually the one that also covers your loose pieces.',
    king: 'King safety is your strength: a few moves of preparation keep it that way.' },
  structure: {
    danger: 'A good structure means nothing if a piece falls: before improving your pawns, check what their pieces can take.',
    order: 'Structure is long-term and tempo is now: make the forcing move first, then fix the pawns.',
    time: 'Your pieces belong on the squares your pawns support: a retreat with no threat wastes the move that would put one there.',
    position: 'Look at the pawns: the move that fixes a weakness of theirs or removes one of yours is usually it.',
    chance: 'Take what they hang: a clean extra pawn is the best structure there is.',
    check: 'Out of check, choose the answer that does not wreck your pawns.',
    king: 'Keep the pawns in front of your king where they are: every push there is a weakness you cannot take back.' },
  risk: {
    danger: 'Risk is your weapon when it is counted: before a sharp move, check what it leaves loose. Calculated risk, not loose pieces.',
    order: 'Complications work best when they have to find only moves: make the forcing move first.',
    time: 'A retreat with no threat is the opposite of your game: keep the tension and make them decide.',
    position: 'If nothing sharp works yet, keep the tension and improve a piece: your chance comes when they release it.',
    chance: 'Even in a fight, take what is free first.',
    check: 'Out of check, pick the answer that keeps the position hard for them, not for you.',
    king: 'Take risks anywhere except around your king: keep that part solid.' }
};
function cureFor(layerId, kind) {
  const fam = FAMILY[kind] || 'danger';
  for (const d of styleValues(layerId)) if (CURE[d] && CURE[d][fam]) return CURE[d][fam];
  return null;
}
// What this moment means for the player's own style: a move of their kind that did not hold (an overreach), or
// their kind of move missed (the position asked for it and they played something else).
function styleTag(fen, mineUci, betterUci, layerId, loss) {
  const F0 = C.features(fen), a = styleFit(fen, mineUci, layerId, F0), b = styleFit(fen, betterUci, layerId, F0);
  if (!a || !b) return null;
  if ((a.level === 'in' || a.level === 'strong') && a.top && loss >= 8) return { kind: 'overreach', value: a.top, a, b };
  if (b.top && b.fit > a.fit && (b.level === 'strong' || (b.level === 'in' && b.fit - a.fit >= (a.q[1] - a.q[0])))) return { kind: 'missed-own', value: b.top, a, b };
  return null;
}
// Over a game: the moves that were clearly the player's style (its top tenth, expressing one of its main values)
// and held up (sound), and their kind of moves that did not (overreaches). The first eight moves are left out:
// developing pieces fits almost every style.
function styleMarkers(g, layerId) {
  const me = g.meta.userColor, sound = [], over = [];
  for (const r of g.recs) {
    if (r.side !== me || r.forced || !r.uci || r.fullmove <= 8) continue;
    const f = styleFit(r.fen, r.uci, layerId); if (!f || !f.top || (f.level !== 'in' && f.level !== 'strong')) continue;
    if (r.loss <= 3 && f.level === 'strong') sound.push({ r, f }); else if (r.loss >= 8) over.push({ r, f });
  }
  return { sound, over };
}

/* ---- chess words in plain language ---- */
const GLOSSARY = {
  counterplay: 'Your own threats while the opponent is busy with their plan: things they have to answer, so they can\'t just carry on. Being worse with counterplay is much better than being worse without it.',
  tempo: 'A move\'s worth of time. Attacking a piece "with tempo" forces the opponent to spend their move saving it, so you develop or improve while they retreat.',
  initiative: 'Being the one making threats, so the opponent has to react to you instead of following their own plan.',
  development: 'Getting your knights, bishops, queen and rooks off their starting squares and into play, ideally before starting an attack.',
  'passive square': 'A square where a piece does little: on the edge, back home, or blocked in by its own pawns. "A knight on the rim is dim."',
  outpost: 'A square in the opponent\'s half that their pawns can never attack, where your knight can sit safely and press.',
  pin: 'A piece that can\'t move (or shouldn\'t) because something more valuable stands behind it on the same line.',
  fork: 'One piece attacking two targets at once, so only one can be saved.',
  skewer: 'Attacking a valuable piece that has to move, exposing something behind it on the same line.',
  'discovered attack': 'Moving one piece out of the way so another piece behind it attacks; the moved piece can make its own threat at the same time.',
  zwischenzug: 'An in-between move: instead of the expected reply (often a recapture), you first play a check or bigger threat, then go back to it.',
  zugzwang: 'A position where every move makes things worse, and having to move is the problem.',
  prophylaxis: 'Stopping the opponent\'s idea before it happens, instead of reacting after.',
  'open file': 'A file with no pawns on it, where rooks are strongest.',
  'isolated pawn': 'A pawn with no friendly pawns on the files next to it, so no pawn can ever defend it.',
  'passed pawn': 'A pawn with no enemy pawns in front of it or on the files next to it: nothing but pieces can stop it promoting.',
  'king safety': 'How hard it is to attack your king: pawns in front of it, defenders near it, and no open lines pointing at it.',
  'hanging piece': 'A piece that is attacked and not defended (or not defended enough): it can simply be taken.',
  exchange: 'Trading pieces. "Winning the exchange" means getting a rook for a bishop or knight.',
  simplify: 'Trading pieces when ahead, so there is less for the opponent to make trouble with.',
  blunder: 'A move that throws away a lot at once: a piece, or a winning position.',
  'candidate moves': 'The short list of moves worth checking before you choose. Good players make the list first, then calculate.',
  calculation: 'Playing the moves out in your head, "if I go here, they go there", before playing on the board.',
  'material': 'The pieces each side has, counted pawn 1, knight 3, bishop 3, rook 5, queen 9.',
  'centre': 'The middle squares (d4, e4, d5, e5). Pieces and pawns there control the most of the board.'
};
const GLOSS_ALIAS = { counterattack: 'counterplay', tempi: 'tempo', 'with tempo': 'tempo', develop: 'development', developing: 'development', passive: 'passive square', 'knight on the rim': 'passive square', pinned: 'pin', forks: 'fork', forked: 'fork', discovered: 'discovered attack', 'discovered check': 'discovered attack', 'in-between move': 'zwischenzug', 'intermezzo': 'zwischenzug', 'hanging': 'hanging piece', 'loose piece': 'hanging piece', 'the exchange': 'exchange', candidates: 'candidate moves', calculate: 'calculation', 'center': 'centre', 'passer': 'passed pawn', 'isolani': 'isolated pawn' };
function findTerm(text) {
  const t = (text || '').toLowerCase();
  const keys = Object.keys(GLOSS_ALIAS).concat(Object.keys(GLOSSARY)).sort((a, b) => b.length - a.length);
  for (const k of keys) if (new RegExp('\\b' + k.replace(/[-/]/g, '.') + '\\b').test(t)) return GLOSS_ALIAS[k] || k;
  return null;
}
function explainTerm(word) { const k = GLOSS_ALIAS[word] || word; return GLOSSARY[k] ? { term: k, text: GLOSSARY[k] } : null; }

/* ---- the coach's lens: the same truth, taught the way this archetype thinks ----
   think: 'pattern' (intuitive rows: what to notice) or 'line' (calculating rows: what to calculate)
   lead:  'king' (attacking rows: initiative and the king) or 'squares' (positional rows: pieces and squares)
   tone:  'warm' (emotional rows: name the feeling) or 'steady' (calm rows: matter of fact)
   plus the coach's own reveal ('try' first or 'show' first), question and closing activity (coaches.js LESSONS). */
function lensFor(P, coach) {
  const ax = (P && P.ax) || [0, 0, 0, 0], L = (coach && coach.lesson) || {};
  return { layer: P && P.id, think: ax[2] > 0 ? 'pattern' : 'line', lead: ax[0] > 0 ? 'king' : 'squares', tone: ax[1] > 0 ? 'warm' : 'steady', reveal: L.reveal || (ax[3] > 0 ? 'show' : 'try'), ask: L.ask || 'What were you going for here?', tryPrompt: L.tryPrompt || 'Your turn: find a better move than {mine}.', close: L.close || 'Any questions about this moment?', name: coach && coach.name };
}
const FAMILY = { pin: 'danger', skewer: 'danger', trapped: 'danger', 'principle-mine': 'position', 'missed-tactic': 'chance', 'missed-mate': 'chance', prepares: 'order', principle: 'position', plan: 'position', promotion: 'danger', clearance: 'chance', flexible: 'develop', retreat: 'time', threat: 'order', later: 'danger', position: 'position', ignored: 'danger', mate: 'danger', guarded: 'danger', opened: 'danger', discovered: 'danger', fork: 'danger', hanging: 'danger', loss: 'danger', 'missed-capture': 'chance', fix: 'danger', tempo: 'order', 'check-answer': 'check', king: 'king' };
const MEANING = {
  time: { king: 'In the opening, time is the advantage: a move spent going backwards is a move they spend bringing pieces out.', squares: 'A central piece that nothing attacks is usually best left where it is.' },
  danger: { king: 'In sharp positions the first blow usually decides, and here they had it ready.', squares: 'One piece stopped doing its job, and everything around it came apart.' },
  chance: { king: 'When a free shot is there, take it: hesitating lets them off the hook.', squares: 'Material won cleanly is the most solid advantage there is.' },
  order: { king: 'Every move they spend retreating is a move your attack gains.', squares: 'Their pieces end up on bad squares, and pieces on bad squares tend to stay there.' },
  check: { king: 'In check, the king\'s safety comes before a piece\'s activity.', squares: 'A blocking piece becomes a target; stepping the king aside often costs less.' },
  king: { king: 'An exposed king is what attackers dream of, and here it was yours.', squares: 'King safety is about structure: the pawns and pieces around the king are its walls.' }
};
const CUE = {
  pin: { pattern: 'Their bishops, rooks and queen lined up with one of your pieces and something bigger behind it.', line: 'For each of your pieces on a line with your king or queen, check which of their pieces looks down that line.' },
  skewer: { pattern: 'Your king or queen on the same line as another of your pieces, with their long-range piece able to reach that line.', line: 'Before moving a big piece onto a line, check what stands behind it.' },
  trapped: { pattern: 'A piece of yours deep in their half with few squares to go back to.', line: 'For a piece far forward, count its safe retreats after their best reply.' },
  'missed-tactic': { pattern: 'Their pieces that are loose, lined up, or a knight-jump apart: that is where tactics live.', line: 'List your checks, captures and threats, and play each one forward two moves.' },
  'missed-mate': { pattern: 'Every check you have, especially near their king.', line: 'Every check you have, to the end, before anything else.' },
  prepares: { pattern: 'The move you would like to play next, and what stops it right now.', line: 'Pick the move you want, then find the move that makes it possible.' },
  principle: { pattern: 'What the move does for your pieces, pawns and king in the long run.', line: 'Compare the positions both moves leave, piece by piece.' },
  'principle-mine': { pattern: 'What the move does for your pieces, pawns and king in the long run.', line: 'Compare the positions both moves leave, piece by piece.' },
  plan: { pattern: 'Where each piece wants to go in the next few moves.', line: 'Play the engine\'s line through on a board and say what each of your moves is for.' },
  clearance: { pattern: 'One of your own pieces standing in front of your bishop, rook or queen: moving it, best with a threat, opens the line.', line: 'For each candidate, look at what it uncovers behind it, not only where it goes.' },
  flexible: { pattern: 'Which of your pieces has one obvious square? Develop that one first.', line: 'Count the squares each undeveloped piece could use: commit the one with the fewest.' },
  retreat: { pattern: 'Is the piece you want to move really attacked? If not, which other piece could use the move?', line: 'Before a retreat, list their threats against the piece. No threat: look for a move that improves another piece.' },
  threat: { pattern: 'Pawn pushes that would hit one of their pieces next move.', line: 'Your pawn pushes, two moves deep: which one gains time on their pieces?' },
  later: { pattern: 'Where the line is heading, not just the next move: which of your pieces could get caught?', line: 'One move deeper than feels necessary: where does the line end?' },
  position: { pattern: 'How the position looks after the move: kings, pawns, and how much room each side\'s pieces have.', line: 'Compare the positions at the end of both lines, not just the material.' },
  ignored: { pattern: 'Your pieces that are attacked right now, before you think about anything else.', line: 'Their captures in the position as it is, before your own plan.' },
  discovered: { pattern: 'One of their pieces standing in front of their bishop, rook or queen, on a line that points at something of yours.', line: 'Their captures first, then what each capture uncovers behind it.' },
  opened: { pattern: 'A piece of yours standing between their long-range piece and a target.', line: 'The lines that run through the square you are leaving, and which of their pieces use them.' },
  hanging: { pattern: 'Which of your pieces your moving piece was protecting.', line: 'For the piece you move: what did it defend, and who defends that now?' },
  guarded: { pattern: 'A pawn standing diagonally in front of the square you want.', line: 'The recapture on that square, then the next one.' },
  fork: { pattern: 'Two of your pieces that one of their knights or their queen could hit from the same square.', line: 'Their knight jumps and checks, two moves deep.' },
  mate: { pattern: 'Every check they have.', line: 'Every check they have, to the end.' },
  loss: { pattern: 'What they can take after your move.', line: 'Their captures after your move, to the end of the exchanges.' },
  'missed-capture': { pattern: 'Anything of theirs you can take for free, before anything clever.', line: 'Your captures first: what wins material outright?' },
  tempo: { pattern: 'Two pushes that both hit a piece: which one leaves it the worse square?', line: 'Both move orders, two moves deep: where does their piece end up each time?' },
  'check-answer': { pattern: 'A free square next to your king.', line: 'Every answer to the check (king moves, captures, blocks) before you calculate any.' },
  king: { pattern: 'Open lines and missing pawns around your king.', line: 'Their attackers against your defenders around the king.' }
};
// The human stopping point. A better move that seems to lose material: most players look one reply deep, see a
// piece gone and stop (a beginner wrote off Nxe5 as "down a knight" and missed the rook that came next). If the
// material comes back within the line, say exactly where people stop and what follows.
// line: the better move, then the reply people fear (the engine's own reply, or the natural recapture that the
// engine would not even play), then the best play after it.
function objection(fen, line) {
  const d = load(fen); if (!d || !line || !line.length) return null;
  const me = d.turn(), b0 = balance(d, me), all = line.slice(0, 10), moves = [];
  let worst = 0, worstAt = -1, back = -1, end = 0;
  for (let i = 0; i < all.length; i++) {
    if (!tryMove(d, all[i])) break; moves.push(all[i]); const net = balance(d, me) - b0; end = net;
    if (i <= 2 && net < worst) { worst = net; worstAt = i; }
    if (worstAt >= 0 && i > worstAt && net >= 0) { back = i; break; }
  }
  if (worst > -2 || back < 0) return null;
  // numbered the way people write it: 3.Nxe5 fxe5 4.Qh5+ Ke7
  const c = load(fen), parts = [];
  moves.forEach((u, i) => { const n = c.moveNumber ? c.moveNumber() : +c.fen().split(' ')[5]; const w = c.turn() === 'w'; const m = tryMove(c, u); parts.push((w ? n + '.' : i === 0 ? n + '...' : '') + m.san); });
  // what it costs, as people count it: "a knight for a pawn"
  const c3 = load(fen), lost = [], won = [];
  for (let i = 0; i <= worstAt; i++) { const m = tryMove(c3, moves[i]); if (m && m.captured) (m.color === me ? won : lost).push(m.captured); }
  const cost = lost.length ? 'a ' + lost.map(nm).join(' and a ') + (won.length ? ' for ' + won.map(x => (x === 'p' ? 'a pawn' : 'a ' + nm(x))).join(' and ') : '') : matSay(-worst);
  return 'It looks like it loses ' + cost + ': after ' + parts.slice(0, worstAt + 1).join(' ') + ', and that is where most players stop looking. Keep going: ' + parts.slice(worstAt + 1, back + 1).join(' ') + (end > 0 ? ', and you come out ' + matSay(end) + ' up.' : ', and it comes back.');
}
function lessonCard(cmp, lens, intentKey, said) {
  if (!cmp) return null;
  lens = lens || { think: 'pattern', lead: 'squares', tone: 'steady' };
  const problem = cmp.mech.find(m => PROBLEM_KINDS.includes(m.kind));
  const answer = cmp.mech.find(m => ANSWER_KINDS.includes(m.kind));
  const plan = cmp.mech.find(m => m.kind === 'plan');
  const how = cmp.mech.find(m => m.kind === 'check-answer' && m !== answer);
  const known = !!(problem || answer);
  const fam = FAMILY[cmp.key] || (cmp.key === 'later' ? 'danger' : null);
  const rows = [];
  // in their own words: say back what they said, so they can see it was heard (and which reason it was taken as)
  if (intentKey) rows.push({ h: 'Your reason', p: (said ? 'You said: "' + (said.length > 90 ? said.slice(0, 88) + '…' : said) + '". ' : '') + judgeIntent(intentKey, cmp, lens.tone) });
  const told = problem && (problem.kind === 'loss' || problem.kind === 'later' || problem.kind === 'position' || problem.kind === 'retreat');
  const sameStory = cmp.mine.text && cmp.mine.text === cmp.better.text;
  const plainMine = 'It leaves you ' + cmp.gap.after.mine + '. The engine\'s line: ' + cmp.mine.line + '.', plainBetter = 'It keeps you ' + cmp.gap.after.better + '. The line: ' + cmp.better.line + '.';
  rows.push({ h: 'Your move, ' + cmp.mine.san, p: !known ? plainMine : [problem ? cap(problem.text) + '.' : '', told || sameStory ? '' : cmp.mine.text].filter(Boolean).join(' ') || plainMine });
  const bStory = !answer && !sameStory && cmp.better.text && !/^Their best answer/.test(cmp.better.text) ? (cmp.better.story && cmp.better.story.net < 0 ? 'Even the best move costs something here: ' + lc(cmp.better.text) : cmp.better.text) : '';
  rows.push({ h: 'Better, ' + cmp.better.san, p: !known ? plainBetter : [answer ? cap(answer.text) + '.' : '', how ? cap(how.text) + '.' : '', bStory].filter(Boolean).join(' ') || plainBetter });
  const obj = objection(cmp.fen, cmp.objectionLine || [cmp.better.uci].concat(cmp.better.pv || []));
  if (obj) rows.push({ h: 'It looks risky', p: obj + (cmp.objectionNote ? ' ' + cmp.objectionNote : '') });
  // what this moment means for their own style (the better move is the coach's own pick, see review.js styleBest)
  const lossWp = C.winPct(cmp.better.cp, null) - C.winPct(cmp.mine.cp, null);
  const tag = lens.layer ? styleTag(cmp.fen, cmp.mine.uci, cmp.better.uci, lens.layer, lossWp) : null;
  if (tag && tag.kind === 'overreach') rows.push({ h: 'Your style', p: 'This was your kind of move, ' + VALUE[tag.value] + ', and that instinct is yours to keep. Here it did not hold; the habit below is how you make it work.' });
  if (tag && tag.kind === 'missed-own') rows.push({ h: 'Your style', p: 'This position was asking for your kind of move: ' + cmp.better.san + ', ' + VALUE[tag.value] + '. That is how your style wins games.' });
  if (!known) rows.push({ h: 'Honestly', p: plan ? cap(plan.text) + '. Play both lines out on the board and see which position you would rather have.' : 'This one is subtle: no piece is lost and no trick decides it, the engine just rates the position after ' + cmp.better.san + ' higher. Play both lines out on the board and see which position you would rather have.' });
  else if (plan && plan.honest && !answer) rows.push({ h: 'The rest', p: cap(plan.text) + '.' });
  // where a principle carries the reason, say where it comes from
  const card = cmp.mech.find(m => (m.kind === 'principle' || m.kind === 'principle-mine') && m.src);
  if (card && card.src.quote) rows.push({ h: 'The principle', p: '"' + card.src.quote + '" (' + card.src.title + ')' });
  if (cmp.gap.pawns >= 0.8) rows.push({ h: 'Why so much', p: 'The difference is ' + cmp.gap.words + ': ' + (cmp.gap.after.mine === cmp.gap.after.better ? 'you stay ' + cmp.gap.after.mine : 'from ' + cmp.gap.after.better + ' to ' + cmp.gap.after.mine) + '.' + (known && fam && MEANING[fam] && cmp.key !== 'position' && (fam !== 'danger' || cmp.mine.mateAgainst || (cmp.mine.story && cmp.mine.story.deep.net <= -2)) && (fam !== 'time' || (problem && problem.opening)) ? ' ' + MEANING[fam][lens.lead] : '') });
  if (cmp.triggers && cmp.triggers.say && ['tactic', 'careful', 'simple'].includes(cmp.triggers.verdict) && fam !== 'order') rows.push({ h: 'Tactic or keep it simple?', p: cmp.triggers.say });
  if (known) {
    const cue = CUE[cmp.key] || CUE.loss;
    rows.push({ h: lens.think === 'line' ? 'What to calculate' : 'What to notice', p: cue[lens.think] });
  }
  // the cure in the style's own terms (falls back to the general habit)
  const habit = (lens.layer && cureFor(lens.layer, known ? cmp.key : 'position')) || (known ? cmp.habit[lens.think] : null);
  if (habit) rows.push({ h: 'The habit', p: habit });
  return { rows, habit, styleTag: tag ? { kind: tag.kind, value: tag.value } : null, family: fam, known, close: lens.close, ask: lens.ask, tryPrompt: (lens.tryPrompt || '').replace('{mine}', cmp.mine.san), reveal: lens.reveal };
}

Object.assign(C, { compareMovesAsync, mechFromClaims, objection, STYLE_Q, VALUE, CURE, styleValues, styleFit, cureFor, styleTag, styleMarkers, lensFor, lessonCard, lineStory, compareMoves, scan, scanText, triggers, intentChoices, judgeIntent, INTENTS, GLOSSARY, findTerm, explainTerm, habitFor, gapWords, stateWords, attacksFrom });
})(typeof window !== 'undefined' ? window : globalThis);
