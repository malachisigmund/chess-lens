/* Chess Lens reasoner: why a move works or fails, found by experiment, never by guessing.

   The explainer used to read labels off the first reply of a line. This module plays the lines out and tests
   them. A reason is only stated when it survives three checks:
     1. it happens on the board: captures are played to the end of the exchanges (a queen trade is not "they take
        your queen"), mates are mates, and every piece and square named is really there;
     2. it separates the two moves: the trick that punishes your move is tried again after the better move, and
        the claim is dropped if it still works there;
     3. its cause is tested directly: "your knight was guarding the rook" is only said if the rook was safe before
        your move and is lost after it.
   What it cannot show, it does not say: a positional gap with no verified reason is reported as exactly that,
   with the engine's plan, never filled with plausible words.

   understand(fen, mine, better)      mine/better: { uci, pv, cp, mate } (mover's point of view after the move).
                                      Returns { claims, key, keyKind, gap, habitKey, ... }. Board work only.
   confirm(u, engine)                 the engine experiments (does their trick still work after the better
                                      move? what did they threaten before your move?), async; upgrades or drops
                                      claims marked pending
   whyWins(fen, seq, side)            how `side` wins material or mates in a line, with the motif checked
                                      geometrically against what the line actually wins
   threats(fen, side)                 what `side` would win if it could move now: the "what do they threaten?"
                                      question, answered with exchanges played out
   Claims are { id, kind, about: 'mine'|'better'|'position', say, proof, gain, check: 'board'|'engine' }. `say`
   is written for the player (you, your, they). The coach voices claims; it never adds reasons of its own. */
(function (G) {
'use strict';
const C = G.Core;
const { VAL, NAME, load, tryMove, balance, other, withTurn, kingSq, att, lineText } = C;
const nm = t => NAME[t];
const FILES = 'abcdefgh';
const at = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? FILES[f] + (r + 1) : null);
const fo = s => s.charCodeAt(0) - 97, ro = s => +s[1] - 1;
const SLIDE = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
SLIDE.q = SLIDE.b.concat(SLIDE.r);
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
// capitalise a sentence, but never a move: 'hxg5 takes...' must stay 'hxg5'
const cap = s => (!s || /^[a-h](x[a-h])?[1-8]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));
function between(a, b) {
  const fa = fo(a), ra = ro(a), fb = fo(b), rb = ro(b);
  if (a === b || !(fa === fb || ra === rb || Math.abs(fa - fb) === Math.abs(ra - rb))) return null;
  const df = Math.sign(fb - fa), dr = Math.sign(rb - ra), out = [];
  let f = fa + df, r = ra + dr;
  while (f !== fb || r !== rb) { out.push(at(f, r)); f += df; r += dr; }
  return out;
}
// squares the piece on s attacks (sliders stop at the first piece in the way)
function reach(ch, s) {
  const p = ch.get(s); if (!p) return [];
  const f = fo(s), r = ro(s), out = [];
  if (SLIDE[p.type]) {
    for (const [df, dr] of SLIDE[p.type]) for (let k = 1; k < 8; k++) { const t = at(f + df * k, r + dr * k); if (!t) break; out.push(t); if (ch.get(t)) break; }
  } else if (p.type === 'n') { for (const [df, dr] of KNIGHT) { const t = at(f + df, r + dr); if (t) out.push(t); } }
  else if (p.type === 'p') { const d = p.color === 'w' ? 1 : -1; for (const df of [-1, 1]) { const t = at(f + df, r + d); if (t) out.push(t); } }
  else if (p.type === 'k') { for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) if (df || dr) { const t = at(f + df, r + dr); if (t) out.push(t); } }
  return out;
}
const vmoves = ch => ch.moves({ verbose: true });
const worth = m => (m.captured ? VAL[m.captured] : 0) + (m.promotion ? VAL[m.promotion] - 1 : 0);
// the cheapest legal capture onto s (legal moves, so pins and x-rays are handled by the rules themselves)
function least(ch, s) {
  let best = null;
  for (const m of vmoves(ch)) { if (m.to !== s || !m.captured || (m.promotion && m.promotion !== 'q')) continue; if (!best || VAL[m.piece] < VAL[best.piece]) best = m; }
  return best;
}
// what the mover really gains by capture m: the capture, then the best recaptures on that square (either side
// may stop when it suits it). A queen trade is 0, not 9.
function seeGain(ch, m) {
  const v = worth(m);
  ch.move(m);
  let g = v;
  if (ch.isCheckmate()) g = 100;
  else { const r = least(ch, m.to); if (r) g = v - Math.max(0, seeGain(ch, r)); }
  ch.undo();
  return g;
}
// quiescence: the best the side to move can gain by captures, everything played out
function qs(ch, depth) {
  if (depth <= 0) return 0;
  let best = 0;
  for (const m of vmoves(ch)) {
    if (!m.captured && !m.promotion) continue;
    const v = worth(m); if (v <= best) continue;
    ch.move(m);
    const r = ch.isCheckmate() ? 100 : v - qs(ch, depth - 1);
    ch.undo();
    if (r > best) best = r;
  }
  return best;
}
// material for `me` once the captures on the board are resolved
function resolved(ch, me) {
  if (ch.isCheckmate()) return ch.turn() === me ? -100 : 100;
  const q = qs(ch, 4);
  return balance(ch, me) + (ch.turn() === me ? q : -q);
}
function findMove(ch, uci) { return vmoves(ch).find(m => m.from + m.to + (m.promotion || '') === uci || (m.from + m.to === uci.slice(0, 4) && !uci[4] && (!m.promotion || m.promotion === 'q'))); }
const uciOf = m => m.from + m.to + (m.promotion || '');

/* ---- a line played out: every ply, with the material for `me` (resolved on demand) ---- */
function walk(fen, ucis, me, max) {
  const ch = load(fen); if (!ch) return null;
  const S = [{ i: 0, fen, bal: balance(ch, me), mate: ch.isCheckmate() }];
  S.me = me;
  for (const u of (ucis || []).slice(0, max || 16)) {
    const who = ch.turn(), before = ch.fen();
    const m = tryMove(ch, u); if (!m) break;
    S.push({ i: S.length, uci: u, san: m.san, who, piece: m.piece, from: m.from, to: m.to, captured: m.captured || null, promo: m.promotion || null, check: ch.inCheck(), mate: ch.isCheckmate(), before, fen: ch.fen(), bal: balance(ch, me) });
  }
  return S;
}
function res(S, k) { const s = S[k]; if (s.res == null) s.res = resolved(load(s.fen), S.me); return s.res; }
const seqOf = (S, upto) => S.slice(1, upto + 1).map(s => s.uci);

/* ---- threats: what `side` wins if it could move now ---- */
function threats(fen, side) {
  const f = fen.split(' ')[1] === side ? fen : withTurn(fen, side);
  const ch = load(f); if (!ch) return null;
  const ok = kingSq(ch, other(side)); if (!ok || att(ch, ok, side).length) return null; // an impossible "pass": their king would be in check
  const out = { mates: [], wins: [] };
  for (const m of vmoves(ch)) {
    if (/#$/.test(m.san)) { out.mates.push({ san: m.san, uci: uciOf(m), m }); continue; }
    if (!m.captured && !m.promotion) continue;
    const g = seeGain(ch, m);
    if (g >= 1) out.wins.push({ san: m.san, uci: uciOf(m), g, m });
  }
  out.wins.sort((a, b) => b.g - a.g);
  out.best = out.mates.length ? 100 : out.wins.length ? out.wins[0].g : 0;
  return out;
}

/* ---- pins: pieces of `victim` that cannot move without exposing something bigger ---- */
function pinsOf(ch, victim) {
  const out = [], G2 = other(victim);
  for (const row of ch.board()) for (const x of row) {
    if (!x || x.color !== G2 || !SLIDE[x.type]) continue;
    const s = x.square, f = fo(s), r = ro(s);
    for (const [df, dr] of SLIDE[x.type]) {
      let first = null;
      for (let k = 1; k < 8; k++) {
        const t = at(f + df * k, r + dr * k); if (!t) break;
        const q = ch.get(t); if (!q) continue;
        if (q.color !== victim) break;
        if (!first) { if (q.type === 'k') break; first = { sq: t, type: q.type }; continue; }
        if (q.type === 'k' || VAL[q.type] > VAL[first.type]) out.push({ pinner: { sq: s, type: x.type }, pinned: first, behind: { sq: t, type: q.type }, absolute: q.type === 'k' });
        break;
      }
    }
  }
  return out;
}
// mate patterns worth naming (only when the board shows them)
function matePattern(S, k) {
  const s = S[k], ch = load(s.fen), v = ch.turn(), ks = kingSq(ch, v); if (!ks) return null;
  const near = reach(ch, ks).filter(t => t);
  const own = near.filter(t => { const q = ch.get(t); return q && q.color === v; });
  if (s.piece === 'n' && own.length === near.length) return { name: 'smothered', say: 'a smothered mate: the king is boxed in by its own pieces' };
  const back = v === 'w' ? 0 : 7, fwd = v === 'w' ? 1 : -1;
  if (ro(ks) === back && 'rq'.includes(s.piece) && ro(s.to) === back) {
    const front = [-1, 0, 1].map(d => at(fo(ks) + d, back + fwd)).filter(Boolean);
    const shut = front.filter(t => { const q = ch.get(t); return q && q.color === v; });
    if (shut.length >= 2) return { name: 'back-rank', say: 'a back-rank mate: the king is shut in by its own pawns' };
  }
  return null;
}
function matSay(n) { n = Math.round(Math.abs(n)); return n >= 9 ? 'a queen\'s worth' : n === 8 ? 'nearly a queen\'s worth' : n === 7 ? 'a rook and two pawns\' worth' : n === 6 ? 'a rook and a pawn\'s worth' : n === 5 ? 'a rook\'s worth' : n === 4 ? 'a piece and a pawn' : n === 3 ? 'a piece' : n === 2 ? 'two pawns\' worth' : 'a pawn'; }
const valuable = (ch, t, by, attackerType) => { const q = ch.get(t); if (!q) return false; if (q.type === 'k') return true; return VAL[q.type] > VAL[attackerType] || att(ch, t, q.color).length === 0; };

/* ---- whyWins: how `side` wins in the line `seq` (side to move first) ----
   Finds the capture that cashes the win (the first one after which the gain is locked in, exchanges resolved),
   then tests the motifs against it: the motif must be what actually wins, not just a shape on the board. */
function whyWins(fen, seq, side) {
  const S = walk(fen, seq, side, 18); if (!S || S.length < 2) return { kind: 'none', gain: 0 };
  const V = other(side), base = S[0].bal, m1 = S[1];
  const mateAt = S.findIndex(s => s.mate);
  if (mateAt > 0 && S[mateAt].who === side) {
    return { kind: 'mate', n: Math.ceil(mateAt / 2), first: m1, last: S[mateAt], pattern: matePattern(S, mateAt), proof: lineText(fen, seqOf(S, mateAt), mateAt), S, side };
  }
  const end = S.length - 1;
  const gain = res(S, end) - base;
  if (gain < 1) return { kind: 'none', gain, first: m1, S, side };
  let j = -1;
  for (let k = 1; k <= end; k++) if (S[k].who === side && (S[k].captured || S[k].promo) && res(S, k) - base >= gain - 0.5) { j = k; break; }
  // a capture is the point only if what it takes is kept: a fork that wins a rook for the knight still nets two
  const cands = S.slice(1, Math.min(end, 11) + 1).filter(s => s.who === side && s.captured && res(S, s.i) - base >= 1 && gain >= Math.min(VAL[s.captured], 2) - 0.5);
  const cash = j > 0 ? S[j] : cands[0] || null;
  const R = { gain, first: m1, cash, S, side, proof: lineText(fen, seqOf(S, Math.min(end, Math.max(j > 0 ? j + 1 : 0, cands.length ? cands[0].i + 1 : 0, 4))), 12) };
  const c0 = load(S[0].fen), c1 = load(m1.fen);
  const m1mv = findMove(c0, m1.uci);
  const firstGain = m1.captured && m1mv ? seeGain(load(S[0].fen), m1mv) : 0;
  const forcing = st => st && (st.check || st.captured);
  // promotion
  const pr = S.slice(1, (j > 0 ? j : end) + 1).find(s => s.who === side && s.promo);
  if (pr && pr.i <= 5 && (!cash || cash === pr || cash.i > pr.i)) return Object.assign(R, { kind: 'promotion', promo: pr }); // later promotions are a consequence, not the point
  // the motif at one of `side`'s moves (k = 1, or k = 3 after a forcing first move)
  const at = k => {
    const mk = S[k], ck = load(mk.fen), after = cands.filter(s => s.i > k);
    if (!mk || mk.who !== side) return null;
    const hit = t => after.find(s => s.to === t);
    // discovered attack: moving a piece opens a long-range piece onto a target, and the line takes it (or it is check)
    for (const row of ck.board()) for (const x of row) {
      if (!x || x.color !== side || !SLIDE[x.type] || x.square === mk.to) continue;
      for (const t of reach(ck, x.square)) {
        const q = ck.get(t); if (!q || q.color !== V) continue;
        if (!(between(x.square, t) || []).includes(mk.from)) continue;
        if (!(q.type === 'k' || valuable(ck, t, side, x.type))) continue;
        const taken = hit(t);
        if (q.type === 'k' && reach(ck, mk.to).includes(t)) return { kind: 'double-check', opener: { sq: x.square, type: x.type }, target: { sq: t, type: 'k' }, key: mk, cash: after[0] || cash };
        if (taken || (q.type === 'k' && after.some(s => s.i === k + 2 && s.from === mk.to))) return { kind: 'discovered', opener: { sq: x.square, type: x.type }, target: { sq: t, type: q.type }, key: mk, cash: taken || after[0] };
      }
    }
    // fork: the moved piece attacks two things worth taking, and the line takes one of them
    if (mk.piece !== 'k') {
      const tg = reach(ck, mk.to).filter(t => { const q = ck.get(t); return q && q.color === V && valuable(ck, t, side, mk.piece); });
      const taken = after.find(s => tg.includes(s.to) || (s.from === mk.to && tg.some(t => ck.get(t).type === s.captured)));
      if (tg.length >= 2 && tg.some(t => ck.get(t).type !== 'k') && taken && taken.i <= k + 4) return { kind: 'fork', by: { sq: mk.to, type: mk.piece }, targets: tg.map(t => ({ sq: t, type: ck.get(t).type })), key: mk, cash: taken };
    }
    // skewer: a long-range piece hits something big, and once it moves, takes what stood behind it
    const rep = S[k + 1];
    if (SLIDE[mk.piece] && rep && rep.who === V) {
      const front = rep.from, fq = ck.get(front);
      const taken = after.find(s => s.from === mk.to && (between(mk.to, s.to) || []).includes(front));
      if (taken && fq && fq.color === V && (fq.type === 'k' || VAL[fq.type] > VAL[taken.captured])) return { kind: 'skewer', front: { sq: front, type: fq.type }, back: { sq: taken.to, type: taken.captured }, by: { sq: mk.to, type: mk.piece }, key: mk, cash: taken };
    }
    // pin: the piece that is lost could not step away when it was their move. Pawns are left out.
    if (!ck.inCheck()) {
      const pins = pinsOf(ck, V).filter(x => x.pinned.type !== 'p');
      for (const s of after) {
        const p = pins.find(x => x.pinned.sq === s.to && (x.pinner.sq === mk.to || reach(ck, mk.to).includes(x.pinned.sq) || att(ck, x.pinned.sq, side).length > att(ck, x.pinned.sq, V).length));
        if (p) return { kind: 'pin', pin: p, key: mk, cash: s };
        const pd = pins.find(x => x.absolute && reach(ck, x.pinned.sq).includes(s.to) && s.to !== x.pinner.sq);
        if (pd) return { kind: 'pinned-defender', pin: pd, key: mk, cash: s };
      }
    }
    return null;
  };
  // check first: a check (or a trade) that leaves them no time, then the capture of something already attacked
  const third = S[3];
  if ((m1.check || (m1.captured && S[2] && S[2].captured && S[2].to === m1.to)) && third && third.who === side && third.captured && cands.includes(third) && third.to !== m1.to) {
    const wasHit = att(c0, third.to, side).length > 0 && (() => { const m = findMove(c0, third.from + third.to); return m && seeGain(load(S[0].fen), m) >= 1; })();
    if (wasHit) return Object.assign(R, { kind: 'in-between', cash: third });
  }
  let M = at(1);
  if (M) return Object.assign(R, M);
  // taking the defender: the first move captures the piece that guarded what the line then takes
  if (m1.captured && firstGain < 1) {
    const s = cands.find(x => x.i > 1 && reach(c0, m1.to).includes(x.to) && x.to !== m1.to);
    const q = s && c0.get(s.to);
    if (s && q && q.color === V) return Object.assign(R, { kind: 'remove-defender', defender: { sq: m1.to, type: m1.captured }, target: { sq: s.to, type: q.type }, cash: s });
  }
  // a sacrifice or trade that pulls a piece: onto a square where it is then won (attraction), or away from a
  // square it was guarding (deflection)
  const tk = S[2];
  if (tk && tk.who === V && tk.captured && tk.to === m1.to && firstGain < 1) {
    const trade = m1.captured && VAL[m1.captured] >= VAL[m1.piece];
    const later = at(3);
    const onIt = cands.find(x => x.i > 2 && (x.to === m1.to || (later && later.targets && later.targets.some(t => t.sq === m1.to))));
    if (tk.piece === 'k' || (onIt && (!trade || later))) return Object.assign(R, { kind: 'decoy', lure: m1, taker: tk, trade, then: later, cash: (later && later.cash) || onIt || cash });
    const away = cands.find(x => x.i > 2 && x.to !== m1.to && reach(c0, tk.from).includes(x.to) && (() => { const m = findMove(c0, x.from + x.to); return !m || seeGain(load(S[0].fen), m) < 1; })());
    if (away) return Object.assign(R, { kind: 'deflection', lure: m1, taker: tk, trade, target: { sq: away.to, type: away.captured }, cash: away });
    if (later) return Object.assign(R, later, { lead: m1 });
  }
  // after a forcing first move, the motif may come one move later
  if (forcing(m1) && S[3]) { M = at(3); if (M) return Object.assign(R, M, { lead: m1 }); }
  // trapped: a piece (not a pawn) that is attacked and every move of it loses it
  if (!c1.inCheck()) for (const s of cands) {
    if (s.i < 3) continue;
    const tsq = s.to, q = c1.get(tsq);
    if (!q || q.color !== V || q.type === 'k' || q.type === 'p' || !att(c1, tsq, side).length) continue;
    const own = vmoves(c1).filter(m => m.from === tsq);
    if (!own.length) continue;
    const safe = own.filter(m => { c1.move(m); const r = least(c1, m.to); const lost = r && seeGain(c1, r) > 0; c1.undo(); return !lost; });
    if (!safe.length) return Object.assign(R, { kind: 'trapped', target: { sq: tsq, type: q.type }, tries: own.length, cash: s });
  }
  // a mate threat that forces the defence, then the win
  if (!m1.captured && !c1.inCheck()) {
    const T = threats(m1.fen, side);
    if (T && T.mates.length) return Object.assign(R, { kind: 'mate-threat', mateWith: T.mates[0].san });
  }
  if (firstGain >= 1) return Object.assign(R, { kind: att(c1, m1.to, V).length ? 'cheaper' : 'free', target: { sq: m1.to, type: m1.captured }, firstGain, more: gain - firstGain >= 2 });
  return Object.assign(R, { kind: 'line' });
}

/* ---- how a win is said: from the point of view of the player (`me`) ---- */
function winSay(R, me) {
  const G2 = R.side, mine = G2 === me;
  const W = mine ? 'you' : 'they', Ws = mine ? 'your' : 'their', Vs = mine ? 'their' : 'your';
  const f0 = R.first, f = R.key || R.first, c = R.cash, got = matSay(R.gain);
  const lead = R.lead ? R.lead.san + (R.lead.check ? ' (check)' : '') + ' first, then ' : '';
  const thenCash = c && c !== f ? ', and ' + c.san + ' takes the ' + nm(c.captured || 'p') : '';
  const short = lineText(R.S[0].fen, seqOf(R.S, Math.min(R.S.length - 1, 6)), 6);
  const thenLine = ', and the line that follows (' + short + ') leaves ' + (mine ? 'you' : 'them') + ' ' + got + ' up';
  switch (R.kind) {
    case 'mate': return (R.n === 1 ? R.last.san + ' is checkmate' : W + ' have a forced mate in ' + R.n + ': ' + R.proof) + (R.pattern ? ' (' + R.pattern.say + ')' : '');
    case 'free': return f.san + ' takes ' + Vs + ' ' + nm(R.target.type) + ' on ' + R.target.sq + ', which had no defender' + (R.more ? thenLine : '');
    case 'cheaper': return f.san + ' takes ' + Vs + ' ' + nm(R.target.type) + ' on ' + R.target.sq + (VAL[f.piece] < VAL[R.target.type] ? ' with a ' + nm(f.piece) + ': even after ' + (mine ? 'they take' : 'you take') + ' back, ' + W + ' are ahead' : ', and ' + (mine ? 'they cannot' : 'you cannot') + ' take back without losing more') + (R.more ? thenLine : '');
    case 'fork': return lead + f.san + ' attacks ' + R.targets.slice().sort((x, y) => (y.type === 'k' ? 99 : VAL[y.type]) - (x.type === 'k' ? 99 : VAL[x.type])).slice(0, 2).map(t => Vs + ' ' + nm(t.type) + (t.type === 'k' ? '' : ' on ' + t.sq)).join(' and ') + ' at once' + (f.check ? ' (with check)' : '') + '. Only one can be saved' + thenCash;
    case 'discovered': return lead + f.san + ' moves the ' + nm(f.piece) + ' out of the way of ' + Ws + ' ' + nm(R.opener.type) + ' on ' + R.opener.sq + ', which now ' + (R.target.type === 'k' ? 'gives check' : 'attacks ' + Vs + ' ' + nm(R.target.type) + ' on ' + R.target.sq) + (f.check && R.target.type !== 'k' ? ', while the ' + nm(f.piece) + ' itself gives check' : '') + thenCash;
    case 'double-check': return lead + f.san + ' is a double check (the ' + nm(f.piece) + ' and the ' + nm(R.opener.type) + ' on ' + R.opener.sq + ' both give check), so the king has to move' + thenCash;
    case 'skewer': return lead + f.san + ' attacks ' + Vs + ' ' + nm(R.front.type) + ' on ' + R.front.sq + ' with ' + Vs + ' ' + nm(R.back.type) + ' on ' + R.back.sq + ' behind it on the same line. Once the ' + nm(R.front.type) + ' moves, ' + c.san + ' takes the ' + nm(R.back.type);
    case 'pin': return (lead ? lead.replace(' first, then ', ' first. Then ') : '') + Vs + ' ' + nm(R.pin.pinned.type) + ' on ' + R.pin.pinned.sq + ' is pinned ' + (R.pin.absolute ? 'to the king' : 'to the ' + nm(R.pin.behind.type) + ' on ' + R.pin.behind.sq) + ' by ' + Ws + ' ' + nm(R.pin.pinner.type) + ' on ' + R.pin.pinner.sq + (R.pin.absolute ? ', so it cannot move' : ': if it steps away, the ' + nm(R.pin.behind.type) + ' behind it is lost') + ', and ' + c.san + ' wins it';
    case 'pinned-defender': return Vs + ' ' + nm(R.pin.pinned.type) + ' on ' + R.pin.pinned.sq + ' looks like it guards ' + c.to + ', but it is pinned to the king by ' + Ws + ' ' + nm(R.pin.pinner.type) + ' on ' + R.pin.pinner.sq + ', so it cannot take back there: ' + c.san + ' wins material';
    case 'remove-defender': return f.san + ' takes ' + Vs + ' ' + nm(R.defender.type) + ', the piece that was guarding ' + Vs + ' ' + nm(R.target.type) + ' on ' + R.target.sq + '. Then ' + c.san + ' takes it';
    case 'decoy': return f0.san + (R.trade ? ' trades, and ' : ' gives up the ' + nm(f0.piece) + ', and ') + R.taker.san + ' drags ' + Vs + ' ' + nm(R.taker.piece) + ' onto ' + f0.to + (R.then ? '. There ' + winSay(Object.assign({}, R, R.then, { lead: null, kind: R.then.kind }), me) : thenCash);
    case 'deflection': return f0.san + (R.trade ? ' is a trade, and ' : ' offers the ' + nm(f0.piece) + ', and ') + 'taking back with ' + R.taker.san + ' pulls ' + Vs + ' ' + nm(R.taker.piece) + ' away from guarding ' + R.target.sq + ': ' + c.san + ' wins the ' + nm(R.target.type);
    case 'in-between': return f0.san + (f0.check ? ' comes with check' : ' forces a recapture') + ', so ' + (mine ? 'they have' : 'you have') + ' no time to save ' + Vs + ' ' + nm(c.captured) + ' on ' + c.to + ': ' + c.san + ' takes it';
    case 'trapped': return Vs + ' ' + nm(R.target.type) + ' on ' + R.target.sq + ' is attacked and has no safe square to go to' + (R.tries ? '' : ' (it cannot move at all)') + ', and ' + c.san + ' wins it';
    case 'promotion': return Ws + ' pawn gets through: ' + R.promo.san + ' makes a new ' + nm(R.promo.promo || 'q');
    case 'mate-threat': return f.san + ' threatens ' + R.mateWith + ' (mate), so ' + (mine ? 'they have' : 'you have') + ' to spend a move defending' + thenLine;
    case 'line': return 'the line runs ' + R.proof + ', and ' + W + ' come out ' + got + ' up';
    default: return '';
  }
}
const HABIT_OF = { 'in-between': 'ignored', mate: 'mate', fork: 'fork', discovered: 'discovered', 'double-check': 'discovered', skewer: 'skewer', pin: 'pin', 'pinned-defender': 'pin', 'remove-defender': 'hanging', decoy: 'line', deflection: 'line', trapped: 'trapped', promotion: 'promotion', 'mate-threat': 'mate', free: 'ignored', cheaper: 'guarded', line: 'later' };

/* ---- a threat only counts if the line treats it as one: they answer it, or it is carried out ---- */
function threatMatters(S, side, th) {
  if (!S || S.length < 3) return true;
  const reply = S[2];
  if (reply.captured && reply.to === S[1].to) return false;   // they simply take the piece that made the threat
  const T2 = threats(reply.fen, side);
  const still = T2 && (th.m && /#$/.test(th.san) ? T2.mates.length : T2.wins.some(w => w.uci === th.uci && w.g >= (th.g || 1) - 0.5));
  if (!still) return true;                                       // their reply dealt with it
  return S.slice(3).some(s => s.who === side && s.uci === th.uci); // still there: only real if it is carried out
}

/* ---- understand: the played move against the better one ---- */
function understand(fen, mine, better, opts) {
  opts = opts || {};
  const ch0 = load(fen); if (!ch0 || !mine) return null;
  const me = ch0.turn(), op = other(me), bal0 = balance(ch0, me);
  const mk = x => {
    if (!x || !x.uci) return null;
    const c = load(fen); const m = tryMove(c, x.uci); if (!m) return null;
    const seq = [x.uci].concat(x.pv || []);
    return { uci: x.uci, san: m.san, m, after: c.fen(), pv: x.pv || [], seq, cp: x.cp, mate: x.mate, S: walk(fen, seq, me, 16) };
  };
  const A = mk(mine), B = better && better.uci !== mine.uci ? mk(better) : null;
  if (!A) return null;
  const claims = []; let n = 0;
  const add = c => { c.id = 'c' + (++n); c.check = c.check || 'board'; claims.push(c); return c; };
  const last = S => S.length - 1;
  const netA = res(A.S, last(A.S)) - bal0, netB = B ? res(B.S, last(B.S)) - bal0 : null;
  const pre = threats(fen, op); // what they threatened before your move
  const cpOf = X => X.mate != null ? (X.mate > 0 ? 10000 : -10000) : X.cp != null ? X.cp : 0;
  const cpA = cpOf(A), cpB = B ? cpOf(B) : cpA;
  const gapCp = cpB - cpA;
  const inCheck = ch0.inCheck();

  // 1. what your move does (credit where it is due)
  if (A.m.captured) add({ kind: 'takes', about: 'mine', say: A.san + ' takes their ' + nm(A.m.captured) + ' on ' + A.m.to });
  const thA = threats(A.after, me), thP0 = threats(fen, me);
  if (thA && !inCheck) {
    if (thA.mates.length && !(thP0 && thP0.mates.length) && threatMatters(A.S, me, thA.mates[0])) add({ kind: 'threat', about: 'mine', say: A.san + ' threatens mate with ' + thA.mates[0].san, threat: thA.mates[0] });
    else if (thA.wins.length && thA.wins[0].g >= 2 && !(thP0 && thP0.wins.some(w => w.uci === thA.wins[0].uci)) && threatMatters(A.S, me, thA.wins[0])) add({ kind: 'threat', about: 'mine', say: A.san + ' threatens ' + thA.wins[0].san + ', which would win ' + matSay(thA.wins[0].g), threat: thA.wins[0] });
  }

  // 2. what punishes your move: only when it really costs you (a queen trade is not a punishment)
  let R = null, refut = null;
  if (A.pv.length) {
    R = whyWins(A.after, A.pv, op);
    if (R.kind === 'mate') refut = add({ kind: 'allows-mate', about: 'mine', say: 'After ' + A.san + ', ' + (R.n === 1 ? R.last.san + ' is checkmate' : 'they have a forced mate in ' + R.n + ': ' + R.proof) + (R.pattern ? ' (' + R.pattern.say + ')' : ''), proof: R.proof, gain: 100, motif: 'mate', habit: 'mate' });
    else if (R.kind !== 'none' && R.gain >= 1 && netA <= -1) {
      refut = add({ kind: 'refutation', about: 'mine', motif: R.kind, say: 'After ' + A.san + ', ' + winSay(R, me) + '.', proof: R.proof, gain: R.gain, net: netA, habit: HABIT_OF[R.kind] || 'loss' });
      refut.say += A.m.captured ? ' You took ' + (A.m.captured === 'p' ? 'a pawn' : 'a ' + nm(A.m.captured)) + ', but in the end you are ' + matSay(netA) + ' down.' : ' In the end you are ' + matSay(netA) + ' down.';
    }
  }
  // why your move allowed it: tested causes only
  let cause = null;
  if (refut && R.kind !== 'mate' && R.first) {
    const f1 = R.first, cashSq = R.cash ? R.cash.to : f1.to, mv = A.m;
    const was = pre && pre.wins.find(w => w.uci === f1.uci && w.g >= Math.min(R.gain, VAL[f1.captured || 'p']) - 0.5);
    const safeBefore = !(pre && pre.wins.some(w => w.m.to === cashSq));
    if (was) {
      cause = add({ kind: 'ignored', about: 'mine', say: 'That capture was already there before your move: your ' + nm(f1.captured) + ' on ' + f1.to + ' was attacked, and ' + A.san + (A.m.captured && VAL[A.m.captured] < VAL[f1.captured] ? ' took something worth less instead' : A.m.captured ? ' took something instead of dealing with it' : ' did not save it, guard it, or make a bigger threat'), habit: 'ignored' });
    } else if (f1.captured && mv.to === f1.to && (() => { const c = load(A.after), m = findMove(c, f1.uci); return m && seeGain(c, m) >= 1; })()) {
      cause = add({ kind: 'cause', cause: 'unsafe-square', about: 'mine', say: A.san + ' puts your ' + nm(mv.piece) + ' on ' + mv.to + ', where their ' + nm(f1.piece) + ' on ' + f1.from + ' can take it' + (mv.captured && VAL[mv.captured] < VAL[mv.piece] ? ', and what you took there is worth less than the ' + nm(mv.piece) : ''), habit: 'guarded' });
    } else {
      const guardedBefore = reach(ch0, mv.from).includes(cashSq) && (() => { const q = ch0.get(cashSq); return q && q.color === me && q.type !== 'k'; })();
      const cA = load(A.after);
      const lostNow = !reach(cA, mv.to).includes(cashSq);
      if (guardedBefore && lostNow && safeBefore && mv.piece !== 'k') {
        cause = add({ kind: 'cause', cause: 'removed-defender', about: 'mine', say: 'Your ' + nm(mv.piece) + ' on ' + mv.from + ' was guarding your ' + nm(ch0.get(cashSq).type) + ' on ' + cashSq + '. After ' + A.san + ' it no longer does', habit: 'hanging' });
      } else {
        // a line you opened: one of their long-range pieces now sees through the square you left
        let opened = null;
        const kq = kingSq(cA, me);
        // the first thing they take comes first, then what the line wins, then a check on your king
        for (const t of [f1.captured ? f1.to : null, cashSq, kq]) {
          if (opened || !t) continue;
          for (const row of cA.board()) for (const x of row) {
            if (opened || !x || x.color !== op || !SLIDE[x.type]) continue;
            const path = between(x.square, t);
            if (!path || !path.includes(mv.from) || path.some(q => q !== mv.from && cA.get(q))) continue;
            if (!SLIDE[x.type].some(([df, dr]) => Math.sign(fo(t) - fo(x.square)) === df && Math.sign(ro(t) - ro(x.square)) === dr)) continue; // it must move that way
            if (R.S.slice(1).some(s2 => s2.who === op && s2.from === x.square) || (t === kq && R.S.slice(1).some(s2 => s2.who === op && s2.check))) opened = { s: x.square, type: x.type, t };
          }
        }
        if (opened && safeBefore) cause = add({ kind: 'cause', cause: 'opened-line', about: 'mine', say: 'Your ' + nm(mv.piece) + ' on ' + mv.from + ' was standing between their ' + nm(opened.type) + ' on ' + opened.s + ' and ' + (opened.t === kq ? 'your king' : 'your ' + nm(cA.get(opened.t) ? cA.get(opened.t).type : 'p') + ' on ' + opened.t) + '. Moving it opened the line', habit: 'opened' });
        else if (R.targets && R.targets.some(t => t.sq === mv.to)) cause = add({ kind: 'cause', cause: 'walked-into', about: 'mine', say: A.san + ' puts your ' + nm(mv.piece) + ' on ' + mv.to + ', one of the squares ' + f1.san + ' hits', habit: R.kind === 'fork' ? 'fork' : 'loss' });
      }
    }
  }

  // 3. the better move
  let win = null;
  if (B) {
    const WB = whyWins(fen, B.seq, me);
    if (WB.kind === 'mate' && (B.mate == null || B.mate > 0)) win = add({ kind: 'mate-available', about: 'better', say: (WB.n === 1 ? B.san + ' is checkmate' : B.san + ' starts a forced mate in ' + WB.n + ': ' + WB.proof) + (WB.pattern ? ' (' + WB.pattern.say + ')' : ''), proof: WB.proof, gain: 100, motif: 'mate', habit: 'missed-mate' });
    else if (WB.kind !== 'none' && WB.gain >= 1 && netB - netA >= 1 && netB >= 1) win = add({ kind: 'wins', about: 'better', motif: WB.kind, say: (WB.first.uci === B.uci || WB.kind === 'line' ? '' : 'With ' + B.san + ' first: ') + winSay(WB, me) + '.', proof: WB.proof, gain: WB.gain, habit: WB.first && WB.first.captured && (WB.kind === 'free' || WB.kind === 'cheaper') ? 'missed-capture' : 'missed-tactic' });
    // does their trick still work after the better move?
    if (refut && !(win && win.kind === 'mate-available')) { const st = stopTest(fen, A, B, R, me, cause); if (st) add(st); }
    // what the better move threatens that yours does not
    const thB = threats(B.after, me);
    if (thB && !win && !inCheck) {
      const w0 = thB.wins[0];
      if (thB.mates.length && !(thA && thA.mates.length) && threatMatters(B.S, me, thB.mates[0])) add({ kind: 'threat', about: 'better', say: B.san + ' threatens mate with ' + thB.mates[0].san, threat: thB.mates[0], habit: 'threat' });
      else if (w0 && w0.g >= 2 && !(thA && thA.wins.some(w => w.m.to === w0.m.to)) && !(thP0 && thP0.wins.some(w => w.uci === w0.uci)) && threatMatters(B.S, me, w0)) add({ kind: 'threat', about: 'better', say: B.san + ' threatens ' + w0.san + ', which would win ' + matSay(w0.g), threat: w0, habit: 'threat' });
    }
    // what the better move makes possible next
    const prep = prepares(fen, B, me);
    if (prep) add(prep);
    // their threat before your move: did yours leave it, and does the better one meet it?
    if (pre && pre.best >= 2 && !claims.some(c => c.kind === 'ignored')) {
      const T0 = pre.mates.length ? pre.mates[0] : pre.wins[0];
      const afterA = threats(A.after, op), afterB = threats(B.after, op);
      const still = T => T && (pre.mates.length ? T.mates.length : T.wins.some(w => w.m.to === T0.m.to && w.g >= T0.g - 0.5));
      // only when it matters: it costs material, or the position after it is much worse
      const carried = S => S.slice(1, 8).some(s2 => s2.who === op && s2.uci === T0.uci); // a check in between can delay it
      const traded = A.m.captured && VAL[A.m.captured] >= T0.g; // your move took as much first: an exchange, not a miss
      if (!traded && carried(A.S) && !still(afterB) && !carried(B.S) && (netA <= -1 || gapCp >= 150)) {
        add({ kind: 'ignored', about: 'mine', say: 'Before your move they already threatened ' + T0.san + (pre.mates.length ? ' (mate)' : ', winning ' + matSay(T0.g)) + ', and ' + A.san + ' does not stop it: in the line they play it', habit: 'ignored' });
        add({ kind: 'meets-threat', about: 'better', say: B.san + ' deals with that threat: after it, ' + T0.san + ' no longer wins anything', habit: 'ignored' });
      }
    }
  }

  // 4. the part material does not explain: measured position differences, and the plan, said honestly
  const explained = refut && refut.kind === 'allows-mate' || win && win.kind === 'mate-available' ? gapCp : B ? Math.max(0, (netB - netA) * 100) : 0;
  const unexplained = gapCp - explained >= Math.max(200, gapCp * 0.6);
  const material = claims.some(c => ['allows-mate', 'refutation', 'mate-available', 'wins', 'ignored'].includes(c.kind));
  if (B && gapCp >= 30 && (!material || unexplained)) {
    // principles first (each checked on this board, separating the two moves), then measured differences
    const pr = C.principleClaims ? C.principleClaims(fen, mine, better, { claims }, { max: 2 }) : [];
    for (const c of pr) add(c);
    const pc = pr.length >= 2 ? [] : positionClaims(fen, A, B, me).slice(0, 2 - pr.length);
    for (const c of pc) add(c);
    const myPlan = B.S.slice(1).filter(s2 => s2.who === me).slice(0, 3);
    add({ kind: 'plan', about: 'better', partial: material, say: (material ? 'The material is not the whole story: the position after it counts for more. ' : pr.length || pc.length ? '' : 'No piece is lost and no tactic decides it. ') + 'The engine\'s line after ' + B.san + ' runs ' + lineText(fen, B.seq, 6) + (myPlan.length > 1 ? '; your moves in it are ' + myPlan.map(s2 => s2.san).join(', ') : ''), proof: lineText(fen, B.seq, 6), honest: true, habit: 'position' });
  }

  // the key claim and the habit it teaches
  const order = ['allows-mate', 'mate-available', 'refutation', 'wins', 'ignored', 'cause', 'stops', 'meets-threat', 'principle', 'prepares', 'threat', 'position', 'plan'];
  const ranked = claims.filter(c => c.kind !== 'takes').slice().sort((a, b2) => order.indexOf(a.kind) - order.indexOf(b2.kind));
  const key = ranked[0] || null;
  const why = claims.find(c => c.kind === 'cause' || c.kind === 'ignored');
  const habitKey = (key && key.kind === 'refutation' && why && why.habit) || (key && key.habit) || 'position';
  return {
    fen, me, op, claims, key: key && key.id, keyKind: key ? key.kind : 'none', habitKey, R, netA, netB,
    mine: { uci: A.uci, san: A.san, line: lineText(fen, A.seq, 8), cp: cpA }, better: B ? { uci: B.uci, san: B.san, line: lineText(fen, B.seq, 8), cp: cpB } : null,
    gap: { cp: gapCp, words: C.gapWords ? C.gapWords(cpA, cpB) : '' }
  };
}

// the trick that punished your move, tried again after the better one
function stopTest(fen, A, B, R, me, cause) {
  const op = other(me), f1 = R.first;
  const cb = load(B.after);
  // you put the piece where it could be taken: the better move simply does not (say so only if it is safe there)
  if (cause && cause.cause === 'unsafe-square') {
    if (B.m.piece !== A.m.piece || B.m.from !== A.m.from) return null;
    const r = least(cb, B.m.to); if (r && seeGain(cb, r) >= 1) return null;
    return { kind: 'stops', about: 'better', say: B.san + ' puts the ' + nm(B.m.piece) + ' on ' + B.m.to + ' instead, where it is safe', habit: 'fix' };
  }
  const mv = findMove(cb, f1.uci);
  const tgt = R.cash ? R.cash.to : f1.to;
  // their capture needed something your move put there: after the better move there is nothing to take
  const there = cb.get(f1.to);
  if (f1.captured && !(there && there.color === me)) return B.m.from === f1.to ? { kind: 'stops', about: 'better', say: cap(B.san + ' moves your ' + nm(B.m.piece) + ' off ' + f1.to + ' before they can take it'), habit: 'fix' } : null;
  if (!mv) {
    let how;
    const pinned = pinsOf(cb, op).find(x => x.pinned.sq === f1.from && x.absolute);
    if (B.m.captured && B.m.to === f1.from) how = B.san + ' takes the ' + nm(f1.piece) + ' that would have played ' + f1.san;
    else if (cb.inCheck()) how = B.san + ' is check, so they have no time for ' + f1.san;
    else if ((between(f1.from, f1.to) || []).includes(B.m.to)) how = B.san + ' blocks the way, so ' + f1.san + ' is not possible';
    else if (pinned) how = 'after ' + B.san + ', their ' + nm(f1.piece) + ' on ' + f1.from + ' is pinned to their king, so ' + f1.san + ' is not possible';
    else if (f1.piece === 'k' && att(cb, f1.to, me).length) how = 'after ' + B.san + ', ' + f1.to + ' is still guarded, so the king cannot take there';
    else if (f1.captured && B.m.from === f1.to) how = B.san + ' moves your ' + nm(B.m.piece) + ' off ' + f1.to + ' before they can take it';
    else return null; // nothing to explain beyond "it is not there": not worth saying
    return { kind: 'stops', about: 'better', say: cap(how), habit: 'fix' };
  }
  // the board experiment: replay their line after the better move as far as it stays legal
  const S2 = walk(B.after, R.S.slice(1).map(s => s.uci), op, 16);
  const replayGain = S2 && S2.length > 1 ? res(S2, S2.length - 1) - S2[0].bal : 0;
  const fullReplay = S2 && S2.length === R.S.length;
  // a capture trick: does the same capture still win?
  if (mv.captured) {
    const g = seeGain(cb, mv);
    if (g < 1) {
      let how;
      if (att(cb, f1.to, me).length > att(load(A.after), f1.to, me).length) how = B.san + ' adds a defender to ' + f1.to + ', so ' + f1.san + ' no longer wins anything';
      else how = 'after ' + B.san + ', ' + f1.san + ' no longer wins anything';
      return { kind: 'stops', about: 'better', say: cap(how), habit: 'fix' };
    }
  } else if (f1.captured) {
    return { kind: 'stops', about: 'better', say: cap(B.san + ' moves your ' + nm(B.m.piece) + ' off ' + f1.to + ' first, so ' + f1.san + ' takes nothing'), habit: 'fix' };
  }
  // the target is out of danger, or the square the trick needs is now covered
  if (R.targets && R.targets.some(t => t.sq === B.m.from) || B.m.from === tgt) return { kind: 'stops', about: 'better', say: cap(B.san + ' takes your ' + nm(B.m.piece) + ' off ' + B.m.from + ' first, so ' + f1.san + ' has nothing to hit there'), habit: 'fix', pending: true, test: { fen: B.after, uci: f1.uci, cpB: B.cp } };
  cb.move(mv);
  const r = least(cb, f1.to);
  const covered = r && r.color === me && seeGain(cb, r) >= VAL[f1.piece] - 0.5;
  cb.undo();
  if (covered && !att(load(A.after), f1.to, me).length) return { kind: 'stops', about: 'better', say: cap(B.san + ' covers ' + f1.to + ', so ' + f1.san + ' would just lose the ' + nm(f1.piece)), habit: 'fix' };
  if (fullReplay && replayGain >= R.gain - 0.5) return null; // the same trick still works: it is not the difference
  // otherwise only the engine can say whether it still works
  return { kind: 'stops', about: 'better', say: 'After ' + B.san + ', ' + f1.san + ' does not work', habit: 'fix', pending: true, test: { fen: B.after, uci: f1.uci, cpB: B.cp } };
}

// your next move in the better line: possible now, or does the better move make it possible?
function prepares(fen, B, me) {
  const S = B.S; if (!S || S.length < 4) return null;
  const m2 = S[3]; if (!m2 || m2.who !== me || B.m.to === m2.from) return null; // the same piece moving on is a plan, not preparation
  if (m2.captured && m2.to === S[2].to) return null; // taking back
  const c = load(fen), mv = findMove(c, m2.uci);
  if (!mv) {
    if ((between(m2.from, m2.to) || []).includes(B.m.from) || B.m.from === m2.to) return { kind: 'prepares', about: 'better', say: B.san + ' clears the way for ' + m2.san + ' next', habit: 'clearance' };
    const r = S[2]; // their reply moved what stood in the way
    if (r && (r.from === m2.to || (between(m2.from, m2.to) || []).includes(r.from))) return { kind: 'prepares', about: 'better', say: 'after ' + B.san + ' ' + r.san + ', the way is open for ' + m2.san, habit: 'clearance' };
    return null;
  }
  // possible now, but would it lose the piece? and is it safe after the better move?
  c.move(mv); const r = least(c, mv.to); const lostNow = r && seeGain(c, r) >= 1; c.undo();
  if (!lostNow) return null;
  const c2 = load(S[2].fen); const mv2 = findMove(c2, m2.uci); if (!mv2) return null;
  c2.move(mv2); const r2 = least(c2, mv2.to); const lostLater = r2 && seeGain(c2, r2) >= 1; c2.undo();
  if (lostLater) return null;
  return { kind: 'prepares', about: 'better', say: B.san + ' prepares ' + m2.san + ': played straight away, ' + m2.san + ' would lose the ' + nm(m2.piece) + ' on ' + m2.to, habit: 'clearance' };
}

// position differences, each named by its piece or square and tied to one move, never just "less room"
function positionClaims(fen, A, B, me) {
  const out = [];
  const op = other(me);
  const FA = C.features(A.after), FB = C.features(B.after);
  const ea = C.features(A.S[A.S.length - 1].fen), eb = C.features(B.S[B.S.length - 1].fen);
  // a passed pawn one step from queening at the end of one line and not the other
  const seventh = (F, c) => F[c].pawns.passed.filter(sq => +sq[1] === (c === 'w' ? 7 : 2));
  const runA = seventh(ea, op).filter(sq => !seventh(eb, op).includes(sq));
  if (runA.length) out.push({ kind: 'position', about: 'mine', say: 'In the line after ' + A.san + ' their passed pawn reaches ' + runA[0] + ', one step from queening; after ' + B.san + ' it never gets that far', habit: 'position' });
  const runB = seventh(eb, me).filter(sq => !seventh(ea, me).includes(sq));
  if (runB.length) out.push({ kind: 'position', about: 'better', say: 'In the line after ' + B.san + ' your passed pawn reaches ' + runB[0] + ', one step from queening', habit: 'position' });
  // a passed pawn for them that only your move allows
  const pa = ea[op].pawns.passed, pb = eb[op].pawns.passed;
  const newP = pa.filter(s => !pb.includes(s));
  if (newP.length && pa.length > pb.length) out.push({ kind: 'position', about: 'mine', say: 'In the line after ' + A.san + ' they get a passed pawn on ' + newP[0] + ', which they do not get after ' + B.san, habit: 'position' });
  // a passed pawn for you
  const qa = ea[me].pawns.passed, qb = eb[me].pawns.passed;
  const myP = qb.filter(s => !qa.includes(s));
  if (myP.length && qb.length > qa.length) out.push({ kind: 'position', about: 'better', say: 'In the line after ' + B.san + ' you get a passed pawn on ' + myP[0], habit: 'position' });
  // king exposure, named by its open squares
  if (ea[me].kingDanger - eb[me].kingDanger >= 15 && ea[me].openNearKing.length) out.push({ kind: 'position', about: 'mine', say: 'After ' + A.san + ' your king ends up exposed: ' + ea[me].openNearKing.slice(0, 2).join(' and ') + ' next to it ' + (ea[me].openNearKing.length > 1 ? 'are' : 'is') + ' open to their pieces', habit: 'king' });
  // a piece of yours left with almost no moves straight after your move, that the better move does not leave so
  const stuckA = FA[me].lowMob.filter(x => x.type !== 'p' && x.type !== 'k' && x.mv <= 1), stuckB = FB[me].lowMob.filter(x => x.mv <= 1).map(x => x.s);
  const st = stuckA.find(x => !stuckB.includes(x.s) && x.s === A.m.to);
  if (st) out.push({ kind: 'position', about: 'mine', say: 'On ' + st.s + ' your ' + nm(st.type) + ' has ' + (st.mv ? 'only one move' : 'no moves at all') + ', so it is out of play', habit: 'position' });
  // pawn damage: a pawn of yours left isolated or doubled by your move
  const isoA = ea[me].pawns.isolated.filter(s => !eb[me].pawns.isolated.includes(s));
  if (isoA.length && ea[me].pawns.isolated.length > eb[me].pawns.isolated.length) out.push({ kind: 'position', about: 'mine', say: 'In the line after ' + A.san + ' your pawn on ' + isoA[0] + ' is left isolated, with no pawns beside it to protect it', habit: 'position' });
  return out.slice(0, 3);
}

/* ---- the engine experiments, for claims the board alone cannot settle ---- */
async function confirm(u, engine, opts) {
  if (!u || !engine) return u;
  const depth = (opts && opts.depth) || 10;
  for (const c of u.claims.filter(x => x.pending && x.test)) {
    try {
      const ch = load(c.test.fen); const m = tryMove(ch, c.test.uci); if (!m) { c.pending = false; continue; }
      if (ch.isCheckmate()) { c.drop = true; continue; }
      const r = await engine.analyse(ch.fen(), { depth, multipv: 1 });
      const l = r && r.lines && r.lines[0]; if (!l) continue;
      const cpMe = l.mate != null ? (l.mate > 0 ? 10000 : -10000) : l.cp; // me to move here
      const cpB = c.test.cpB != null ? c.test.cpB : 0;
      if (cpMe >= Math.min(cpB, 300) - 80) { c.pending = false; c.check = 'engine'; c.say += ' (if they try it: ' + C.lineText(ch.fen(), l.pv, 3) + (l.mate != null && l.mate > 0 ? ', and you mate first)' : ', and you are fine)'); c.reply = l.pv[0]; }
      else c.drop = true;
    } catch (e) { /* leave it pending: it will not be voiced */ }
  }
  u.claims = u.claims.filter(c => !c.drop);
  return u;
}
// claims a coach may voice: everything checked, nothing pending
function voiced(u) { return u ? u.claims.filter(c => !c.pending) : []; }
function claimText(u, opts) {
  const cs = voiced(u); const keyFirst = cs.slice().sort((a, b) => (b.id === u.key) - (a.id === u.key));
  return keyFirst.map(c => (opts && opts.ids ? '[' + c.id + '] ' : '') + cap(c.say.replace(/\.$/, '')) + '.').join(' ');
}

Object.assign(C, { understand, confirm, whyWins, winSay, threats, threatMatters, seeGain, pinsOf, walkLine: walk, voiced, claimText, matePattern, reachOf: reach, betweenSq: between });
})(typeof window !== 'undefined' ? window : globalThis);
