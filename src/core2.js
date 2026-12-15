/* Chess Lens core, part 2: reports, strengths/weaknesses, style, puzzle focus, explanations. */
(function (G) {
'use strict';
const C = G.Core;
const { VAL, NAME, LETTER, SIDE, other, load, tryMove, features, detectMotifs, lineWP, winPct, lineText, fmtEval } = C;

/* ---------- Chess.com tactic themes: what they are, how to spot them ---------- */
const THEMES = {
  'Fork / Double Attack': ['One piece attacks two targets at once, so only one can be saved.', 'Look for squares where a knight, queen or pawn would hit two loose or valuable pieces, especially with check.'],
  'Pin': ['A piece cannot move without exposing something more valuable behind it.', 'Line up bishops, rooks and queens with the enemy king or queen; then attack the pinned piece again.'],
  'Skewer': ['A valuable piece is attacked, moves away, and the piece behind it falls.', 'Check along lines where the king or queen stands in front of another piece.'],
  'Discovered Attack/Check': ['Moving one piece uncovers an attack from a piece behind it.', 'Spot your own pieces standing in front of your bishops, rooks and queen, pointing at the enemy king or queen.'],
  'Double Check': ['Two pieces give check at once, so the king must move.', 'Look for discovered checks where the moving piece also gives check.'],
  'Hanging Piece': ['An undefended or under-defended piece can simply be taken.', 'Before every move, list the opponent\'s loose pieces and count attackers against defenders.'],
  'Trapped Piece': ['A piece has no safe square left and will be won.', 'Watch for pieces on the rim and bishops shut in by pawns, then take away their last square.'],
  'Removal of the Defender': ['Capture or deflect the piece that guards a key square or piece.', 'Ask "what is defending that?" and whether you can take or chase the defender first.'],
  'Decoy/Deflection': ['Force a piece onto a bad square, or away from its defensive job.', 'Look for sacrifices on squares the king or a defender must take on.'],
  'Overloading': ['One defender has too many jobs and cannot do them all.', 'Find enemy pieces guarding two things, then attack both.'],
  'Interference': ['Put a piece between an enemy piece and what it defends.', 'Look for lines of defence you can block with tempo.'],
  'Clearance Sacrifice': ['Give up a piece to clear a square, file or diagonal for another.', 'Notice when your own piece is in the way of a stronger idea.'],
  'X-Ray Attack': ['A piece attacks or defends through another piece on the same line.', 'Count pieces lined up on files and diagonals, both yours and theirs.'],
  'Zugzwang/Zwischenzug': ['A zwischenzug is an in-between move: instead of the "automatic" recapture, you first play a check or a bigger threat that the opponent must answer, and take back afterwards, on better terms. (Chess.com files zugzwang, where any move makes things worse, under the same theme; Chess Lens finds the in-between moves.)', 'Before the "automatic" recapture, check for a stronger check or threat first.'],
  'Desperado': ['A doomed piece grabs material before it is lost.', 'When a piece is lost anyway, see what it can take on its way out.'],
  'Windmill': ['A see-saw of discovered checks wins material move after move.', 'Look for a rook and bishop combination around the enemy king.'],
  'Sacrifice': ['Give up material for a bigger gain: mate, material back, or a winning attack.', 'Check every capture and check, even those that seem to lose material.'],
  'Queen Sacrifice': ['Give up the queen to force mate or win more.', 'When the enemy king is exposed, include queen sacrifices among your candidate moves.'],
  'Exchange Sacrifice': ['Give a rook for a bishop or knight for lasting positional or attacking gains.', 'Look for enemy pieces that defend everything; trading a rook for them can collapse the position.'],
  'Mate in 1': ['Checkmate in one move.', 'Look at every check first.'],
  'Mate in 2': ['A forced mate in two moves.', 'Find checks and quiet moves that take away the king\'s last squares.'],
  'Mate in 3+': ['A longer forced mating sequence.', 'Calculate forcing lines (checks, then captures) to the end.'],
  'Mating Net': ['The king is surrounded by checks and controlled squares.', 'Count the king\'s flight squares and take them away one by one.'],
  'Back Rank': ['The king is stuck on its first rank behind its own pawns.', 'If the enemy king has no luft, look for rook or queen checks on the back rank.'],
  'Smothered Mate': ['A knight mates a king boxed in by its own pieces.', 'Corner kings with pieces on g8/h7/g7 invite knight checks on f7 or h6.'],
  'Support Mate': ['A queen mates next to the king, supported by another piece.', 'Find squares beside the king your queen can reach with a guard behind it.'],
  'Basic Checkmates': ['Mating a lone king with king and queen or rook.', 'Use the box method and bring your king up.'],
  'Attacking the Castled King': ['Tactics that break open a castled king.', 'Count attackers against defenders near the king; open files and weakened pawns are triggers.'],
  'Vulnerable King': ['Tactics against a king with few defenders.', 'An uncastled or stripped king is a target: bring pieces and give checks.'],
  'Attacking f7/f2': ['Tactics against the weak f7/f2 square, defended only by the king.', 'In the opening, watch for bishop and queen battery hits on f7/f2.'],
  'Pawn Promotion': ['A pawn reaches the last rank.', 'Count how many moves the pawn needs and who controls the queening square.'],
  'Underpromotion': ['Promoting to a knight, bishop or rook instead of a queen.', 'Check for stalemate tricks or knight checks before auto-queening.'],
  'Perpetual Check': ['Endless checks force a draw.', 'When losing, look for exposed enemy kings you can check forever.'],
  'Stalemate': ['A defensive trick: the side with no legal moves draws.', 'When far behind, look for ways to leave your king with no moves.'],
  'Defense': ['The only move that holds the position.', 'First identify the opponent\'s threat, then compare every way to meet it.'],
  'Endgame Tactic': ['A tactical shot in the endgame.', 'Endgames still have forks, skewers and promotion tricks; keep checking forcing moves.'],
  'Simplification': ['Trading down into a clearly winning position.', 'When ahead, trade pieces (not pawns) and remove counterplay.'],
  'En Passant': ['Capturing a pawn that just moved two squares.', 'Remember en passant is only available on the very next move.'],
  'Quiet Move': ['A non-capture, non-check move that creates an unstoppable threat.', 'After checking forcing moves, look for quiet moves that add a decisive attacker.'],
  'Material Win': ['A sequence that simply wins material.', 'Count attackers and defenders on every contested piece.']
};
const THEME_ORDER = Object.keys(THEMES);
const CHESSCOM = new Set(['Attacking f7/f2', 'Attacking the Castled King', 'Back Rank', 'Basic Checkmates', 'Clearance Sacrifice', 'Decoy/Deflection', 'Defense', 'Desperado', 'Discovered Attack/Check', 'Double Check', 'En Passant', 'Endgame Tactic', 'Exchange Sacrifice', 'Fork / Double Attack', 'Hanging Piece', 'Interference', 'Mate in 1', 'Mate in 2', 'Mate in 3+', 'Mating Net', 'Overloading', 'Pawn Promotion', 'Perpetual Check', 'Pin', 'Queen Sacrifice', 'Removal of the Defender', 'Sacrifice', 'Simplification', 'Skewer', 'Smothered Mate', 'Stalemate', 'Support Mate', 'Trapped Piece', 'Underpromotion', 'Vulnerable King', 'Windmill', 'X-Ray Attack', 'Zugzwang/Zwischenzug']);
const META = new Set(['Quiet Move', 'Material Win', 'Endgame Tactic', 'Simplification', 'Defense']);

/* ---------- 9 playing styles ---------- */
const STYLES = {
  // "plays" follows the definitions in the Chess.com thread "Chess styles in depth" (2015), in Chess Lens's words;
  // "thread" lists that thread's example players; "who" adds famous players often described this way.
  Technical: { plays: 'Plays familiar openings they know inside out and steers for positions they understand; positionally grounded. Can feel uneasy in unfamiliar territory and may concede something to avoid being attacked.', thread: ['GM Igor Novikov', 'GM Alex Wojtkiewicz', 'IM John Donaldson'], who: ['Akiba Rubinstein', 'Ulf Andersson', 'Vladimir Kramnik'], improve: ['Widen your comfort zone: play one unfamiliar opening a week in casual games.', 'Practise defending, so that you never concede positions just to avoid an attack.', 'Train Defense and Endgame Tactic puzzles.', 'Book: "Silman\'s Complete Endgame Course" (Jeremy Silman).'] },
  Positional: { plays: 'Varies openings and relies on broad understanding: structure, weak squares and good against bad pieces. The difference from the technical player is mostly psychological.', thread: ['GM Yasser Seirawan', 'GM Joel Benjamin', 'GM Julio Becerra'], who: ['Anatoly Karpov', 'Tigran Petrosian', 'José Raúl Capablanca'], improve: ['Keep calculating: positional players most often lose to tactics they did not see.', 'Study pawn structures and the plans that go with them.', 'Train Defense and Hanging Piece puzzles to protect your edges.', 'Book: "Chess Structures: A Grandmaster Guide" (Mauricio Flores Rios).'] },
  Attacking: { plays: 'At home with the initiative and doesn\'t always need heavy calculation to attack. Can struggle against solid technical players, but once through the defences often lands a knockout.', thread: ['GM Larry Christiansen', 'WIM Jennifer Shahade', 'FM Dmitry Zilberstein'], who: ['Mikhail Tal', 'Garry Kasparov', 'Rashid Nezhmetdinov', 'Alireza Firouzja'], improve: ['Study classic attacking games and ask why each piece joins the attack.', 'Learn when an attack is premature: count attackers against defenders first.', 'Train Attacking the Castled King, Sacrifice and Mate in 2/3 puzzles.', 'Book: "The Art of Attack in Chess" (Vladimir Vuković).'] },
  Calculating: { plays: 'Works hard over the board and trusts raw calculation, sometimes at the cost of intuition and the clock.', thread: ['GM Alex Ivanov', 'GM Gregory Kaidanov', 'GM Walter Browne'], who: ['Fabiano Caruana', 'Garry Kasparov', 'Veselin Topalov'], improve: ['Build pattern knowledge so you calculate less in familiar positions and save the clock.', 'Use candidate-move discipline: list options first, then calculate each once.', 'Train Mate in 3+, Removal of the Defender and Zwischenzug puzzles.', 'Book: "Grandmaster Preparation: Calculation" (Jacob Aagaard).'] },
  Tricky: { plays: 'Plays unorthodox, confusing moves and is always hunting for traps. The unorthodoxy, more than the calculation or the attack, is what marks this style.', thread: ['GM Alex Shabalov', 'GM Julian Hodgson', 'GM Pavel Blatny', 'IM Yuri Lapshun'], who: ['Hikaru Nakamura', 'Frank Marshall', 'Baadur Jobava'], improve: ['Keep the tricks, but check that the trap isn\'t simply bad if they see it.', 'Study defence so you can survive when a trick fails.', 'Train Defense, Perpetual Check and Stalemate puzzles.', 'Book: "Chess for Tigers" (Simon Webb).'] },
  Dynamic: { plays: 'Well rounded but leaning aggressive and tactical, with enterprising, double-edged openings; still comfortable when the position goes dry.', thread: ['GM Hikaru Nakamura', 'GM Nick de Firmian', 'FM David Pruess'], who: ['Garry Kasparov', 'Levon Aronian', 'Richard Rapport'], improve: ['Learn which imbalances favour you (bishop pair, passed pawns, initiative).', 'Review games where your initiative ran out, and find the moment it was lost.', 'Train Exchange Sacrifice, Clearance and Interference puzzles.', 'Book: "Dynamic Chess Strategy" (Mihai Suba).'] },
  Practical: { plays: 'Plays fast to put the opponent on the clock and steers away from the opponent\'s strengths; often has real gaps in opening theory.', thread: ['GM Leonid Yudasin', 'IM Jay Bonin'], who: ['Emanuel Lasker', 'Viktor Korchnoi', 'Magnus Carlsen'], improve: ['Fill the theory holes in your main lines so speed isn\'t built on sand.', 'Keep your clock edge, but slow down at the critical moments.', 'Train speed sets (Puzzle Rush) plus Defense puzzles.', 'Book: "The Seven Deadly Chess Sins" (Jonathan Rowson).'] },
  Intuitive: { plays: 'Sees where the pieces belong and moves quickly, but can lean on instinct too much when a position demands hard work.', thread: ['GM John Fedorowicz'], who: ['José Raúl Capablanca', 'Viswanathan Anand', 'Boris Spassky'], improve: ['Feed your intuition: play through many master games quickly.', 'Double-check intuitive moves in sharp positions, where intuition fails most.', 'Train high volumes of themed puzzles for pattern storage.', 'Book: "Improve Your Chess Pattern Recognition" (Arthur van de Oudeweetering).'] },
  Logical: { plays: 'Looks for the objectively best move. Solid in every phase but rarely spectacular, and adapts well to unfamiliar positions.', thread: ['GM Jonathan Rowson', 'IM Vinay Bhat'], who: ['Mikhail Botvinnik', 'Vladimir Kramnik', 'Wilhelm Steinitz'], improve: ['Add some risk: in equal positions choose the move that asks the opponent questions.', 'Study annotated games that explain plans move by move.', 'Train Quiet Move and Defense puzzles.', 'Book: "Logical Chess: Move by Move" (Irving Chernev).'] }
};

/* ---------- aggregation ---------- */
function newSide() {
  return { gl: { wins: 0, attackWins: 0, shortWins: 0, endgameWins: 0, gambits: 0, early: 0, earlyMessy: 0, steer: 0, steerN: 0, longCastle: 0, castled: 0, qTrades: 0, qTradeInit: 0 }, mx: { n: 0, withNext: 0, problems: 0, cracks: 0, practical: 0, acc: [], tempo: [] }, calmTempo: [], tricks: 0, moves: 0, accs: [], cls: {}, phase: {}, piece: {}, color: { w: [], b: [] }, time: { low: [], normal: [] }, speed: { fast: [], normal: [], slow: [] }, quiet: [], sharp: [], themes: {}, allowed: {}, tactic: { n: 0, found: 0 }, defense: { n: 0, found: 0 }, mates: { n: 0, found: 0 }, losses: [], checksCaps: 0, kz: 0, adv: 0, imb: 0, sacs: 0, trapsSet: 0, trapsWorked: 0, pressureMade: 0, games: 0, gameAccs: [], winning: 0, converted: 0, losing: 0, saved: 0, spentRatio: [], timeouts: 0, score: 0, expScore: 0, blunders: 0, mistakes: 0 };
}
function push(o, k, v) { (o[k] = o[k] || []).push(v); }
function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }
function median(a) { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; }
function std(a) { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : 0; }
// A "messy" position: at least two of these hold for the move's position. Built only from what the engine pass
// already stored on each move record, so it costs nothing (an earlier version analysed the board again for every
// move and froze phones for a minute on big reports). Cached on the record.
//   only one good move (critical) · material unbalanced · a sharp swing position with checks or captures flying ·
//   pressure on a king zone · a threat was left unanswered · a tactical shot was available
function isMessy(r) {
  if (r._messy != null) return r._messy;
  let n = 0;
  if (r.gap >= 8) n++;
  if (r.imbalance) n++;
  if ((r.check || r.captured) && Math.abs((r.wpBefore == null ? 50 : r.wpBefore) - 50) < 40) n++;
  if ((r.kzGain || 0) > 0) n++;
  if (r.threatIgnored) n++;
  if (r.opp && r.opp.kind) n++;
  return (r._messy = n >= 2);
}

function openingName(meta) {
  const u = meta.ecoUrl || '';
  let name = meta.opening || '';
  if (!name && u) {
    name = decodeURIComponent(u.split('/openings/')[1] || '').replace(/-/g, ' ');
    const cut = name.search(/\s\d/); if (cut > 0) name = name.slice(0, cut);
  }
  name = name.trim() || (meta.eco || 'Unknown opening');
  const words = name.split(' ');
  const end = words.findIndex(w => /^(Defense|Defence|Opening|Game|Gambit|Attack|System|Variation)$/.test(w));
  const family = end >= 0 ? words.slice(0, end + 1).join(' ') : words.slice(0, 3).join(' ');
  return { name, family };
}

// Game-level evidence for one side of one game: how it won, its opening choices, castling, queen trades,
// and whether its moves steered into messy positions.
function gameLevel(g, rs, gl, side, res) {
  const R = g.recs, last = R[R.length - 1];
  if (res === 'win') {
    gl.wins++;
    const mine = R.slice(-12).filter(r => r.side === side);
    if (/#/.test(last.san) || mine.filter(r => r.check).length >= 2 || mine.some(r => (r.kzGain || 0) >= 2)) gl.attackWins++;
    if (last.fullmove <= 30) gl.shortWins++;
    if (last.phase === 'endgame') gl.endgameWins++;
  }
  // gambit: down material for at least three of the side's own moves within the first 12 moves, without standing worse
  let down = 0, gambit = false;
  for (const r of rs) { if (r.fullmove > 12) break; if (r.bal != null && r.bal <= -1 && r.wpAfter >= 40) { if (++down >= 3) gambit = true; } else down = 0; }
  if (gambit) gl.gambits++;
  for (const r of rs) if (r.fullmove <= 15 && !r.forced) { gl.early++; if (isMessy(r)) gl.earlyMessy++; }
  // steering: after this side's move, is the opponent's position messy?
  for (const r of rs) { const nx = R[r.i + 1]; if (nx && !nx.forced) { gl.steerN++; if (isMessy(nx)) gl.steer++; } }
  const cs = rs.find(r => /^O-O/.test(r.san)); if (cs) { gl.castled++; if (cs.san.startsWith('O-O-O')) gl.longCastle++; }
  // early queen trade (by move 25): who started it
  const qi = R.findIndex(r => r.captured === 'q' && r.fullmove <= 25);
  if (qi >= 0 && R[qi + 1] && R[qi + 1].captured === 'q') { gl.qTrades++; if (R[qi].side === side) gl.qTradeInit++; }
}
function aggregate(games) {
  const S = { you: newSide(), peers: newSide() };
  const openings = {}; const results = { win: 0, draw: 0, loss: 0, byColor: { w: { win: 0, draw: 0, loss: 0 }, b: { win: 0, draw: 0, loss: 0 } }, byClass: {} };
  const timeline = []; const ratings = []; const oppRatings = [];
  const examples = { opp: [], err: [] };
  for (const g of games) {
    const meta = g.meta, me = meta.userColor;
    if (!g.recs || !g.recs.length) continue;
    ratings.push(meta.userRating); oppRatings.push(meta.oppRating);
    const sideRecs = { you: g.recs.filter(r => r.side === me), peers: g.recs.filter(r => r.side !== me) };
    // game-level per side
    for (const who of ['you', 'peers']) {
      const s = S[who], rs = sideRecs[who];
      s.games++;
      const accs = rs.filter(r => r.cls !== 'Forced' && r.cls !== 'Book').map(r => r.acc);
      const ga = C.gameAcc(accs); if (ga != null) s.gameAccs.push(ga);
      const res = who === 'you' ? meta.result : (meta.result === 'win' ? 'loss' : meta.result === 'loss' ? 'win' : 'draw');
      s.score += res === 'win' ? 1 : res === 'draw' ? 0.5 : 0;
      // conversion & saves (wp after own moves)
      let winRun = 0, hadWin = false, hadLoss = false;
      for (const r of rs) { if (r.wpAfter >= 85) { winRun++; if (winRun >= 2) hadWin = true; } else winRun = 0; if (r.wpAfter <= 15) hadLoss = true; }
      if (hadWin) { s.winning++; if (res === 'win') s.converted++; }
      if (hadLoss) { s.losing++; if (res !== 'loss') s.saved++; }
      if (res === 'loss' && /time/i.test(meta.termination || '')) s.timeouts++;
      const spents = rs.map(r => r.spent).filter(x => x != null);
      const med = median(spents);
      gameLevel(g, rs, s.gl, who === 'you' ? me : (me === 'w' ? 'b' : 'w'), res);
      for (const r of rs) {
        s.moves++;
        if (r.cls !== 'Forced' && r.cls !== 'Book') s.accs.push(r.acc);
        s.cls[r.cls] = (s.cls[r.cls] || 0) + 1;
        if (r.cls === 'Forced') continue;
        push(s.phase, r.phase, r.acc);
        push(s.piece, r.piece, r.acc);
        s.color[r.side].push(r.acc);
        s.losses.push(r.loss);
        if (r.loss >= 20) s.blunders++; else if (r.loss >= 10) s.mistakes++;
        if (r.clock != null && meta.base) {
          const low = r.clock <= Math.max(10, Math.min(60, 0.1 * meta.base + 2 * (meta.inc || 0)));
          (low ? s.time.low : s.time.normal).push(r.acc);
        }
        if (r.spent != null && med) {
          const ratio = r.spent / med; s.spentRatio.push(meta.base ? r.spent / Math.max(1, meta.base / 40 + (meta.inc || 0)) : null);
          (ratio < 0.5 ? s.speed.fast : ratio > 2 ? s.speed.slow : s.speed.normal).push(r.acc);
        }
        if (r.gap >= 8) s.sharp.push(r.acc); else if (r.gap < 3 && Math.abs(r.wpBefore - 50) < 30) s.quiet.push(r.acc);
        {
          const nx = g.recs[r.i + 1], messy = isMessy(r);
          if (nx && !nx.forced && r.loss >= 1 && r.loss < 8 && nx.gap >= 8) s.tricks++;
          if (messy) {
            const mx = s.mx; mx.n++; mx.acc.push(r.acc);
            if (nx && !nx.forced) { mx.withNext++; if (nx.gap >= 8) mx.problems++; if (nx.loss >= 10) mx.cracks++; if (r.loss >= 2 && r.loss < 8 && nx.gap >= 8) mx.practical++; }
            if (r.spent != null && med) mx.tempo.push(r.spent / med);
          } else if (r.spent != null && med) s.calmTempo.push(r.spent / med);
        }
        if (r.check || r.captured) s.checksCaps++;
        s.kz += Math.max(0, r.kzGain || 0); s.adv += r.advance || 0; if (r.imbalance) s.imb++;
        if (r.cls === 'Brilliant') s.sacs++;
        if (r.opp) {
          const bucket = r.opp.kind === 'tactic' ? s.tactic : s.defense; bucket.n++; if (r.opp.found) bucket.found++;
          for (const t of r.opp.themes) { const o = s.themes[t] = s.themes[t] || { n: 0, found: 0 }; o.n++; if (r.opp.found) o.found++; }
          if (r.opp.themes.some(t => /^Mate/.test(t))) { s.mates.n++; if (r.opp.found) s.mates.found++; }
          if (who === 'you' && !r.opp.found && examples.opp.length < 400) examples.opp.push({ fen: r.fen, best: r.best, played: r.uci, san: r.san, themes: r.opp.themes, kind: r.opp.kind, loss: r.loss, game: meta, ply: r.i });
        }
        if (r.allowed) for (const t of r.allowed) s.allowed[t] = (s.allowed[t] || 0) + 1;
        if (who === 'you' && r.loss >= 10 && examples.err.length < 400) examples.err.push({ fen: r.fen, best: r.best, played: r.uci, san: r.san, allowed: r.allowed || [], loss: r.loss, game: meta, ply: r.i, cls: r.cls });
      }
      // traps & pressure: look at the next opponent move after each own move
      for (const r of rs) {
        const next = g.recs[r.i + 1]; if (!next) continue;
        if (r.loss >= 1 && r.loss < 8) { s.trapsSet++; if (next.loss >= 10) s.trapsWorked++; }
        if (next.opp && next.opp.kind === 'defense') s.pressureMade++;
      }
    }
    // expected score from accuracy difference (simple logistic), for "practical" rating
    const ya = S.you.gameAccs[S.you.gameAccs.length - 1], pa = S.peers.gameAccs[S.peers.gameAccs.length - 1];
    if (ya != null && pa != null) { const e = 1 / (1 + Math.exp(-(ya - pa) / 6)); S.you.expScore += e; S.peers.expScore += 1 - e; }
    // results
    results[meta.result]++; results.byColor[me][meta.result]++;
    const tc = meta.timeClass || 'other'; results.byClass[tc] = results.byClass[tc] || { win: 0, draw: 0, loss: 0 }; results.byClass[tc][meta.result]++;
    const on = openingName(meta); const key = (me === 'w' ? 'White: ' : 'Black: ') + on.family;
    const o = openings[key] = openings[key] || { name: on.family, color: me, n: 0, score: 0, acc: [], variations: {} };
    o.n++; o.score += meta.result === 'win' ? 1 : meta.result === 'draw' ? 0.5 : 0; if (ya != null) o.acc.push(ya); o.variations[on.name] = (o.variations[on.name] || 0) + 1;
    timeline.push({ t: meta.endTime, acc: ya, peer: pa, rating: meta.userRating });
  }
  timeline.sort((a, b) => a.t - b.t);
  const seq = games.filter(g => g.recs && g.recs.length).slice().sort((a, b) => (a.meta.endTime || 0) - (b.meta.endTime || 0)).map(g => g.meta.result);
  const after = seq.slice(1).filter((_, i) => seq[i] === 'loss'), sc = r => r === 'win' ? 1 : r === 'draw' ? 0.5 : 0;
  const afterLoss = after.length >= 4 ? { n: after.length, score: after.reduce((t, r) => t + sc(r), 0) / after.length, overall: seq.reduce((t, r) => t + sc(r), 0) / seq.length } : null;
  const conc = ['w', 'b'].map(c => { const o = Object.values(openings).filter(x => x.color === c).sort((a, b) => b.n - a.n); const n = o.reduce((t, x) => t + x.n, 0); return n >= 5 ? (o.slice(0, 2).reduce((t, x) => t + x.n, 0)) / n : null; }).filter(x => x != null);
  return { afterLoss, conc: conc.length ? mean(conc) : null, S, openings, results, timeline, examples, n: games.length, avgRating: mean(ratings), avgOpp: mean(oppRatings), minRating: Math.min(...ratings), maxRating: Math.max(...ratings) };
}

/* ---------- derived metrics ---------- */
function rate(o) { return o && o.n ? o.found / o.n : null; }
function metrics(A) {
  const M = {};
  for (const who of ['you', 'peers']) {
    const s = A.S[who];
    const nm = Math.max(1, s.moves);
    M[who] = {
      acc: mean(s.gameAccs), moveAcc: mean(s.accs),
      opening: mean(s.phase.opening || []), middlegame: mean(s.phase.middlegame || []), endgame: mean(s.phase.endgame || []),
      nOpening: (s.phase.opening || []).length, nMiddlegame: (s.phase.middlegame || []).length, nEndgame: (s.phase.endgame || []).length,
      tactics: rate(s.tactic), nTactics: s.tactic.n, defense: rate(s.defense), nDefense: s.defense.n, mates: rate(s.mates), nMates: s.mates.n,
      blunders: s.blunders / nm * 100, mistakes: s.mistakes / nm * 100,
      conversion: s.winning ? s.converted / s.winning : null, nWinning: s.winning,
      saves: s.losing ? s.saved / s.losing : null, nLosing: s.losing,
      lowTime: mean(s.time.low), nLowTime: s.time.low.length, normalTime: mean(s.time.normal),
      fast: mean(s.speed.fast), nFast: s.speed.fast.length, slow: mean(s.speed.slow), nSlow: s.speed.slow.length, normalSpeed: mean(s.speed.normal),
      quiet: mean(s.quiet), nQuiet: s.quiet.length, sharp: mean(s.sharp), nSharp: s.sharp.length,
      forcing: s.checksCaps / nm, kz: s.kz / nm, adv: s.adv / nm, imb: s.imb / nm, sacs: s.sacs / nm * 100,
      trap: s.trapsSet ? s.trapsWorked / s.trapsSet : null, pressure: s.pressureMade / nm,
      messyN: s.mx.n, messyShare: s.mx.n / nm, messyAcc: s.mx.acc.length >= 8 ? mean(s.mx.acc) : null,
      problems: s.mx.withNext >= 8 ? s.mx.problems / s.mx.withNext : null, cracks: s.mx.withNext >= 8 ? s.mx.cracks / s.mx.withNext : null,
      practical: s.mx.n >= 8 ? s.mx.practical / s.mx.n : null, tricks: s.tricks / nm,
      messyTempo: s.mx.tempo.length >= 8 && s.calmTempo.length >= 8 ? mean(s.mx.tempo) / Math.max(0.05, mean(s.calmTempo)) : null,
      accSwing: s.gameAccs.length >= 4 ? std(s.gameAccs) : null,
      attackWins: s.gl.wins >= 4 ? s.gl.attackWins / s.gl.wins : null, shortWins: s.gl.wins >= 4 ? s.gl.shortWins / s.gl.wins : null, endgameWins: s.gl.wins >= 4 ? s.gl.endgameWins / s.gl.wins : null,
      gambits: s.games ? s.gl.gambits / s.games : null, earlyMessy: s.gl.early >= 20 ? s.gl.earlyMessy / s.gl.early : null, steer: s.gl.steerN >= 20 ? s.gl.steer / s.gl.steerN : null,
      longCastle: s.gl.castled >= 4 ? s.gl.longCastle / s.gl.castled : null, qTradeInit: s.gl.qTrades >= 3 ? s.gl.qTradeInit / s.gl.qTrades : null, nWins: s.gl.wins,
      consistency: std(s.losses), timeUse: mean(s.spentRatio.filter(x => x != null)),
      score: s.games ? s.score / s.games : null, exp: s.games ? s.expScore / s.games : null,
      white: mean(s.color.w), black: mean(s.color.b),
      pieces: Object.fromEntries(['p', 'n', 'b', 'r', 'q', 'k'].map(k => [k, mean(s.piece[k] || [])])), nPieces: Object.fromEntries(['p', 'n', 'b', 'r', 'q', 'k'].map(k => [k, (s.piece[k] || []).length])),
      cls: s.cls, moves: s.moves, themes: s.themes, allowed: s.allowed, timeouts: s.timeouts, games: s.games
    };
  }
  return M;
}

/* ---------- strengths & weaknesses ---------- */
function skillList(M) {
  const Y = M.you, P = M.peers, out = [];
  const conf = n => Math.sqrt(n) / (Math.sqrt(n) + 3);
  const add = (key, label, y, p, n, scale, higher, unit, why) => {
    if (y == null || p == null || !n) return;
    const d = (y - p) / scale * (higher ? 1 : -1);
    out.push({ key, label, you: y, peer: p, n, score: d * conf(n), unit, why });
  };
  add('opening', 'Opening play', Y.opening, P.opening, Y.nOpening, 4, true, 'acc', 'Accuracy of your moves in the first 12 moves.');
  add('middlegame', 'Middlegame play', Y.middlegame, P.middlegame, Y.nMiddlegame, 4, true, 'acc', 'Accuracy once development is done and pieces are still on.');
  add('endgame', 'Endgame play', Y.endgame, P.endgame, Y.nEndgame, 4, true, 'acc', 'Accuracy when few pieces remain.');
  add('tactics', 'Spotting winning tactics', Y.tactics, P.tactics, Y.nTactics, 0.12, true, 'pct', 'How often you found the winning shot when one existed.');
  add('defense', 'Finding only-moves in defence', Y.defense, P.defense, Y.nDefense, 0.12, true, 'pct', 'How often you found the one move that held a difficult position.');
  add('mates', 'Finishing with mate', Y.mates, P.mates, Y.nMates, 0.15, true, 'pct', 'How often you found a forced mate that was on the board.');
  add('blunders', 'Avoiding blunders', Y.blunders, P.blunders, Y.moves, Math.max(0.6, P.blunders * 0.4), false, 'per100', 'Blunders per 100 moves (a move that drops 20%+ winning chances).');
  add('conversion', 'Converting winning positions', Y.conversion, P.conversion, Y.nWinning, 0.15, true, 'pct', 'Share of clearly winning positions that you actually won.');
  add('saves', 'Saving bad positions', Y.saves, P.saves, Y.nLosing, 0.15, true, 'pct', 'Share of clearly lost positions you still drew or won.');
  add('lowTime', 'Play in time trouble', Y.lowTime, P.lowTime, Y.nLowTime, 5, true, 'acc', 'Accuracy when your clock was low.');
  add('fast', 'Quick intuitive moves', Y.fast, P.fast, Y.nFast, 4, true, 'acc', 'Accuracy on moves you played much faster than usual.');
  add('quiet', 'Quiet, positional positions', Y.quiet, P.quiet, Y.nQuiet, 3, true, 'acc', 'Accuracy when no tactics were present and many moves were fine.');
  add('sharp', 'Sharp, critical positions', Y.sharp, P.sharp, Y.nSharp, 5, true, 'acc', 'Accuracy when one move was clearly better than the rest.');
  for (const [k, lbl] of [['q', 'Queen moves'], ['r', 'Rook moves'], ['b', 'Bishop moves'], ['n', 'Knight moves'], ['k', 'King moves'], ['p', 'Pawn moves']]) add('piece_' + k, lbl, Y.pieces[k], P.pieces[k], Y.nPieces[k], 4, true, 'acc', 'Accuracy when moving this piece.');
  add('white', 'Playing White', Y.white, P.black, Y.games, 4, true, 'acc', 'Your accuracy with White vs peers with Black in the same games.');
  add('black', 'Playing Black', Y.black, P.white, Y.games, 4, true, 'acc', 'Your accuracy with Black vs peers with White in the same games.');
  // themes
  for (const t of THEME_ORDER) {
    const y = Y.themes[t], p = P.themes[t];
    if (y && y.n >= 2 && p && p.n >= 2 && !META.has(t)) add('theme_' + t, (/Sacrifice/.test(t) ? 'Finding winning sacrifices: ' : 'Spotting: ') + t, y.found / y.n, p.found / p.n, y.n, 0.15, true, 'pct', /Sacrifice/.test(t) ? 'When a sacrifice was the one winning move, how often you found it. This is not about the sacrifices you choose to play: see Your sacrifices.' : THEMES[t][0]);
    const ya = (Y.allowed[t] || 0) / Math.max(1, Y.moves) * 100, pa = (P.allowed[t] || 0) / Math.max(1, P.moves) * 100;
    if (!META.has(t) && (Y.allowed[t] || 0) >= 3 && (Y.allowed[t] || 0) + (P.allowed[t] || 0) >= 4) add('allow_' + t, 'Not falling for: ' + t, ya, pa, (Y.allowed[t] || 0) + 3, Math.max(0.3, pa * 0.5), false, 'per100', 'How often your mistakes allowed this tactic (per 100 moves).');
  }
  return out.sort((a, b) => b.score - a.score);
}
function strengthsWeaknesses(M) {
  const L = skillList(M);
  const strengths = L.filter(x => x.score > 0.25).slice(0, 6);
  const weaknesses = L.filter(x => x.score < -0.25).sort((a, b) => a.score - b.score).slice(0, 7);
  return { strengths, weaknesses, all: L };
}

/* ---------- style ---------- */
/* ---------- the four personality axes ----------
   Each axis is a spectrum between two poles (as in Chess.com's personality quiz). Every term is one piece of
   evidence: an indicator from styleProfile's "ind" (you vs your peers, roughly -3..+3), a weight, and what it means
   when your number is higher / lower than your peers'. Positive weight pushes toward the first pole.
   Axis value = tanh(sum of weight x indicator), from -1 (second pole) to +1 (first pole).
   Edit the weights or add terms here; any new indicator must also be added to "ind" in styleProfile.
   The weights were calibrated on 30 masters with known rows (tools/calibrate.js): each axis keeps its terms on
   the side given here, and terms that did not help separate the masters were set to 0. "confidence" is how often
   the calibrated axis put a master on the right pole when that master was left out of the fit (0.5 = coin toss).
   From games alone only attacking/positional is clearly better than chance; the other three axes lean on the
   personality test when you have taken it (see assignLayer in app.js). */
const AXIS_SPEC = {
  attacking: { confidence: 0.69, poles: ['Attacking', 'Positional'], terms: [
    ['forcing', 0, 'pct', 'forcing', 'more of your moves are checks or captures', 'fewer of your moves are checks or captures'],
    ['kz', 0, 'num', 'kz', 'you aim more pieces at the enemy king', 'you aim fewer pieces at the enemy king'],
    ['sacRate', 0.43, 'sac', null, 'you give up material for the initiative more often', 'you rarely give up material'],
    ['adv', 0, 'num', 'adv', 'your pieces push further into the opponent\'s half', 'you keep your pieces further back'],
    ['quietEdge', 0, null, null, 'you are relatively stronger in quiet, strategic positions than in sharp ones', 'you are relatively stronger in sharp positions than in quiet ones'],
    ['attackWins', 0, 'pct', 'attackWins', 'more of your wins finish with an attack on the king', 'fewer of your wins finish with an attack on the king'],
    ['shortWins', 0, 'pct', 'shortWins', 'more of your wins are over by move 30', 'your wins take longer'],
    ['gambits', 1.037, 'pct', 'gambits', 'you play gambits (material for time in the opening) more often', 'you rarely gambit material in the opening'],
    ['earlyMessy', 0, 'pct', 'earlyMessy', 'your openings get sharp sooner', 'your openings stay calmer'],
    ['longCastle', 0, 'pct', 'longCastle', 'you castle queenside more often', 'you castle queenside less often'],
    ['endgameWins', 0, 'pct', 'endgameWins', 'more of your wins come in the endgame', 'fewer of your wins come in the endgame'],
    ['qTradeInit', 0, 'pct', 'qTradeInit', 'you are usually the one who trades queens early', 'you usually avoid early queen trades']
  ] },
  emotional: { confidence: 0.52, poles: ['Emotional', 'Calm'], terms: [
    ['tilt', 0.381, null, null, 'your mistakes cluster after setbacks (a mistake, a lost game, a losing position)', 'your level holds after setbacks'],
    ['accSwing', 0.034, 'num', 'accSwing', 'your accuracy swings more from game to game', 'your accuracy is steadier from game to game'],
    ['consistency', -0.01, null, null, 'your play within a game is steadier', 'your play within a game is more uneven'],
    ['imb', 0.057, 'pct', 'imb', 'you steer into unbalanced material more often', 'you keep material balanced'],
    ['specShare', 0, 'spec', null, 'more of your sacrifices are gambles', 'your sacrifices are mostly sound'],
    ['resultTilt', 0.166, null, null, 'your results drop in the games right after a loss', 'your results hold up after a loss']
  ] },
  // Intuition vs calculation: in messy positions, does the player set hard problems and take practical chances
  // (pattern, feel, big-picture judgement), or work the lines out and find the exact moves?
  intuitive: { confidence: 0.52, poles: ['Intuitive', 'Calculating'], terms: [
    ['problems', 0.245, 'pct', 'problems', 'in messy positions your moves more often leave the opponent only one good reply', 'in messy positions your moves less often leave the opponent a single narrow path'],
    ['practical', 0, 'pct', 'practical', 'you take practical chances: small objective concessions that hand the opponent a hard problem', 'you rarely trade objective accuracy for practical chances'],
    ['messyTempo', 0, 'x', 'messyTempo', 'you slow down much more in messy positions (working lines out)', 'you play messy positions at close to your normal speed (feel and patterns)'],
    ['specShare', 0.353, 'spec', null, 'your sacrifices are more often for initiative and activity than for a worked-out win', 'your sacrifices are more often worked out to a concrete result'],
    ['cracks', 0, 'pct', 'cracks', 'opponents go wrong more often right after your moves in messy positions', 'opponents go wrong less often right after your moves in messy positions'],
    ['fast', 0.542, 'acc', 'fast', 'your quick moves hold up better (pattern recognition)', 'your quick moves cost you more than your peers\''],
    ['messyAcc', 0, 'acc', 'messyAcc', 'you are more precise than your peers in messy positions', 'you are less precise than your peers in messy positions'],
    ['sharp', 0, 'acc', 'sharp', 'you find the only move more often when there is one', 'you miss only-moves more often'],
    ['tactics', 0, 'pct', 'tactics', 'you find winning combinations more often', 'you find winning combinations less often'],
    ['steer', 0, 'pct', 'steer', 'your moves steer the game into messy positions more often', 'your moves keep the game tidier']
  ] },
  studious: { confidence: 0.60, poles: ['Studious', 'Playful'], terms: [
    ['opening', 0, 'acc', 'opening', 'your openings are more accurate than your peers\' (preparation)', 'your openings are less accurate than your peers\''],
    ['repertoire', 0, null, null, 'you stick to a steady repertoire', 'you vary your openings a lot'],
    ['conversion', 0, 'pct', 'conversion', 'you convert winning positions more reliably', 'you let more winning positions slip'],
    ['tricks', -0.528, 'pct', 'tricks', 'you set more tricks: small concessions that leave the opponent one narrow path', 'you set fewer tricks'],
    ['saves', -0.387, 'pct', 'saves', 'you swindle more results out of bad positions', 'you save fewer bad positions'],
    ['gambits', 0, 'pct', 'gambits', 'you play gambits more often', 'you rarely gambit material']
  ] }
};
function axisFmt(kind, v) { if (v == null) return null; return kind === 'pct' ? Math.round(v * 100) + '%' : kind === 'acc' ? v.toFixed(1) : kind === 'x' ? v.toFixed(2) + '×' : v.toFixed(2); }
function computeAxes(ind, M, ctx) {
  const out = {}, val = {}, why = {};
  const SP = ctx && ctx.SP;
  for (const [k, spec] of Object.entries(AXIS_SPEC)) {
    let sum = 0; const parts = [];
    for (const [key, w, fmt, mkey, hi, lo] of spec.terms) {
      const z = ind[key] || 0; if (!z) continue;
      const c = w * z; sum += c;
      let you = null, peer = null;
      if (mkey && M) { you = axisFmt(fmt, M.you[mkey]); peer = axisFmt(fmt, M.peers[mkey]); }
      else if (fmt === 'sac' && SP) { you = (SP.you.perGame * 10).toFixed(1) + ' per 10 games'; peer = (SP.peers.perGame * 10).toFixed(1); }
      else if (fmt === 'spec' && SP && SP.you.n) { you = Math.round((1 - SP.you.sound) * 100) + '% not fully sound'; peer = SP.peers.n ? Math.round((1 - SP.peers.sound) * 100) + '%' : null; }
      parts.push({ key, c, text: z > 0 ? hi : lo, you, peer });
    }
    const v = Math.tanh(sum);
    val[k] = v; out[k] = Math.round(50 + 50 * v);
    why[k] = parts.filter(p => Math.sign(p.c) === Math.sign(v) && Math.abs(p.c) >= 0.05).sort((a, b) => Math.abs(b.c) - Math.abs(a.c)).slice(0, 3);
  }
  return { axes: out, axv: val, axisWhy: why };
}
function styleProfile(M, A, ctx) {
  const Y = M.you, P = M.peers;
  const phaseSd = o => { const v = [o.opening, o.middlegame, o.endgame].filter(x => x != null); return v.length >= 2 ? std(v) : null; };
  const z = (y, p, scale) => (y == null || p == null) ? 0 : Math.max(-3, Math.min(3, (y - p) / scale));
  const ind = {
    forcing: z(Y.forcing, P.forcing, 0.04), kz: z(Y.kz, P.kz, 0.15), adv: z(Y.adv, P.adv, 0.25), sacs: z(Y.sacs, P.sacs, 0.25),
    sharp: z(Y.sharp, P.sharp, 4), tactics: z(Y.tactics, P.tactics, 0.12), mates: z(Y.mates, P.mates, 0.15),
    quiet: z(Y.quiet, P.quiet, 3), endgame: z(Y.endgame, P.endgame, 4), conversion: z(Y.conversion, P.conversion, 0.15),
    trap: z(Y.trap, P.trap, 0.06), saves: z(Y.saves, P.saves, 0.15), pressure: z(Y.pressure, P.pressure, 0.02),
    imb: z(Y.imb, P.imb, 0.05), fast: z(Y.fast, P.fast, 4), timeUse: z(Y.timeUse, P.timeUse, 0.3),
    consistency: -z(Y.consistency, P.consistency, 2), blunders: -z(Y.blunders, P.blunders, Math.max(0.6, (P.blunders || 1) * 0.4)),
    results: z(Y.score != null && Y.exp != null ? Y.score - Y.exp : null, 0, 0.08), lowTime: z(Y.lowTime, P.lowTime, 5),
    repertoire: A && A.conc != null ? Math.max(-3, Math.min(3, (A.conc - 0.55) / 0.15)) : 0,
    clockEdge: z(P.moves ? P.nLowTime / P.moves : null, Y.moves ? Y.nLowTime / Y.moves : null, 0.03),
    balance: -z(phaseSd(Y), phaseSd(P), 2), sharpOpen: z(Y.opening != null && Y.nOpening ? Y.forcing : null, P.forcing, 0.04),
    // for the four personality axes (AXIS_SPEC)
    opening: z(Y.opening, P.opening, 4), quietEdge: z(Y.quiet, P.quiet, 3) - z(Y.sharp, P.sharp, 4),
    problems: z(Y.problems, P.problems, 0.05), practical: z(Y.practical, P.practical, 0.03), cracks: z(Y.cracks, P.cracks, 0.03),
    messyTempo: z(Y.messyTempo, P.messyTempo, 0.25), messyAcc: z(Y.messyAcc, P.messyAcc, 4), tricks: z(Y.tricks, P.tricks, 0.015),
    accSwing: z(Y.accSwing, P.accSwing, 2),
    // game level: outcomes and opening choices
    attackWins: z(Y.attackWins, P.attackWins, 0.12), shortWins: z(Y.shortWins, P.shortWins, 0.12), endgameWins: z(Y.endgameWins, P.endgameWins, 0.12),
    gambits: z(Y.gambits, P.gambits, 0.08), earlyMessy: z(Y.earlyMessy, P.earlyMessy, 0.05), steer: z(Y.steer, P.steer, 0.03),
    longCastle: z(Y.longCastle, P.longCastle, 0.12), qTradeInit: z(Y.qTradeInit, 0.5, 0.15),
    resultTilt: A && A.afterLoss ? z(A.afterLoss.overall - A.afterLoss.score, 0, 0.12) : 0
  };
  const raw = {
    Attacking: 0.35 * ind.forcing + 0.35 * ind.kz + 0.2 * ind.sacs + 0.1 * ind.adv,
    Calculating: 0.4 * ind.sharp + 0.25 * ind.tactics + 0.15 * ind.mates + 0.2 * ind.timeUse,
    Positional: 0.5 * ind.quiet - 0.2 * ind.forcing + 0.15 * ind.consistency - 0.15 * ind.repertoire,
    Technical: 0.35 * ind.endgame + 0.3 * ind.conversion + 0.2 * ind.repertoire + 0.15 * ind.quiet,
    Tricky: 0.5 * ind.trap + 0.3 * ind.saves + 0.2 * ind.pressure,
    Dynamic: 0.3 * ind.imb + 0.25 * ind.sacs + 0.25 * ind.pressure + 0.2 * ind.balance,
    Practical: 0.3 * ind.results + 0.25 * ind.clockEdge + 0.2 * ind.lowTime + 0.15 * ind.saves - 0.1 * ind.timeUse,
    Intuitive: 0.6 * ind.fast - 0.4 * ind.timeUse,
    Logical: 0.4 * ind.consistency + 0.35 * ind.blunders + 0.25 * ind.balance
  };
  const ranked = Object.entries(raw).map(([k, v]) => ({ style: k, score: Math.round(Math.max(3, Math.min(97, 50 + 22 * v))) })).sort((a, b) => b.score - a.score);
  // indicators that need the sacrifice profile and mistake causes (computed outside; optional)
  const SP = ctx && ctx.SP, CA = ctx && ctx.CA;
  if (SP && SP.you.games >= 10) {
    ind.sacRate = Math.max(-3, Math.min(3, (SP.you.perGame - SP.peers.perGame) / Math.max(0.1, 0.5 * (SP.peers.perGame || 0.2))));
    if (SP.you.n >= 3 && SP.peers.n >= 3) ind.specShare = Math.max(-3, Math.min(3, ((1 - SP.you.sound) - (1 - SP.peers.sound)) / 0.2));
  }
  if (CA && CA.all) {
    const ca = Object.fromEntries(CA.all.map(x => [x.key, x.score]));
    const t = Math.max(0, ca.afterOwnError || 0) + 0.8 * Math.max(0, ca.afterLoss || 0) + 0.5 * Math.max(0, ca.losing || 0) + 0.5 * Math.max(0, ca.afterOppBlunder || 0);
    ind.tilt = Math.max(-1, Math.min(3, 2 * t - 0.5));
  }
  const AX = computeAxes(ind, M, ctx);
  // the thread's tenth category: no clear style yet
  const forming = ranked[0].score < 57;
  return { ranked, primary: ranked[0], secondary: ranked[1], ind, axes: AX.axes, axv: AX.axv, axisWhy: AX.axisWhy, forming };
}

/* ---------- puzzle focus ---------- */
function puzzleFocus(M) {
  const Y = M.you, P = M.peers, out = [];
  for (const t of THEME_ORDER) {
    if (!CHESSCOM.has(t)) continue;
    const y = Y.themes[t] || { n: 0, found: 0 }, p = P.themes[t] || { n: 0, found: 0 };
    const yr = y.n ? y.found / y.n : null, pr = p.n ? p.found / p.n : null;
    const allowY = (Y.allowed[t] || 0) / Math.max(1, Y.moves) * 100, allowP = (P.allowed[t] || 0) / Math.max(1, P.moves) * 100;
    let pr2 = 0, why = [];
    if (y.n >= 1) {
      const deficit = (pr != null ? pr : 0.6) - (yr != null ? yr : 0.6);
      pr2 += deficit * Math.sqrt(y.n) * 2 + (1 - (yr || 0)) * Math.min(1.5, y.n / 4);
      why.push('You found ' + y.found + ' of ' + y.n + ' (' + Math.round(100 * (yr || 0)) + '%)' + (pr != null && p.n >= 2 ? ', peers found ' + Math.round(100 * pr) + '%' : ''));
    }
    if (allowY > 0) { pr2 += Math.max(0, allowY - allowP) * 2.5 + allowY * 0.8; why.push('it was used against you ' + (Y.allowed[t] || 0) + '×' + (allowP ? ' (' + allowY.toFixed(1) + ' vs ' + allowP.toFixed(1) + ' per 100 moves for peers)' : '')); }
    const w = why.join('; ');
    if (pr2 > 0.15) out.push({ theme: t, priority: pr2, why: w.charAt(0).toUpperCase() + w.slice(1), info: THEMES[t], you: yr, peer: pr, n: y.n, allowed: Y.allowed[t] || 0 });
  }
  out.sort((a, b) => b.priority - a.priority);
  if (!out.length) out.push({ theme: 'Defense', priority: 0.1, why: 'Not enough data yet, but Defense is the most common gap at every level.', info: THEMES.Defense, n: 0, allowed: 0 });
  return out.slice(0, 8);
}

/* ---------- explanations ---------- */
function list(a) { return a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
function matWords(d) {
  if (d >= 9) return 'a queen\'s worth of material';
  if (d >= 5) return 'a rook\'s worth of material';
  if (d >= 3) return 'a piece';
  if (d === 2) return 'the exchange or two pawns';
  if (d === 1) return 'a pawn';
  return '';
}
function describeSide(F, c) {
  const o = other(c), f = F[c], g = F[o], S = [], W = [];
  const dm = f.material - g.material;
  if (dm >= 1) {
    let what = matWords(dm);
    if (f.count.r > g.count.r && f.count.n + f.count.b < g.count.n + g.count.b && dm <= 3) what = 'the exchange (rook for a minor piece)';
    S.push({ t: 'Up ' + what, d: 'Material ' + f.material + ' vs ' + g.material + ' (pawns = 1, minors = 3, rook = 5, queen = 9).' });
  } else if (dm <= -1) W.push({ t: 'Down ' + matWords(-dm), d: 'Needs activity or threats to compensate.' });
  if (f.bishopPair && !g.bishopPair) S.push({ t: 'Bishop pair', d: 'Two bishops grow stronger as the position opens.' });
  // king
  if (f.kingDanger >= 18) W.push({ t: 'King under fire', d: list([f.kingAttackers.length ? f.kingAttackers.length + ' enemy piece' + (f.kingAttackers.length > 1 ? 's aim' : ' aims') + ' at the king zone' : '', f.openNearKing.length ? 'lines near the king: ' + list(f.openNearKing) : '', 'pawn cover: ' + f.shield].filter(Boolean)) + '.' });
  else if (F.phase !== 'endgame' && !f.castled && F.fullmove > 9) W.push({ t: 'King still in the centre', d: 'It can be hit along central files once they open.' });
  else if (F.phase !== 'endgame' && f.kingDanger < 8 && f.castled) S.push({ t: 'Safe king', d: 'Castled with ' + f.shield + ' pawn' + (f.shield === 1 ? '' : 's') + ' in front and few attackers nearby.' });
  if (F.phase === 'endgame' && f.kingSq) {
    const centr = 3.5 - Math.max(Math.abs(C.fOf(f.kingSq) - 3.5), Math.abs(C.rOf(f.kingSq) - 3.5));
    const centrO = g.kingSq ? 3.5 - Math.max(Math.abs(C.fOf(g.kingSq) - 3.5), Math.abs(C.rOf(g.kingSq) - 3.5)) : 0;
    if (centr - centrO >= 1) S.push({ t: 'More active king', d: 'In endgames the king is a fighting piece; this one is closer to the centre.' });
  }
  // pawns
  const P = f.pawns;
  if (P.passed.length) {
    const adv = P.passed.filter(s => (c === 'w' ? C.rOf(s) >= 4 : C.rOf(s) <= 3));
    S.push({ t: (P.protectedPassed.length ? 'Protected passed pawn' : 'Passed pawn') + (P.passed.length > 1 ? 's' : '') + ' on ' + list(P.passed), d: adv.length ? 'Advanced to ' + list(adv) + ': it ties down enemy pieces.' : 'No enemy pawn can stop it; push it when your pieces support it.' });
  }
  if (P.isolated.length) W.push({ t: 'Isolated pawn' + (P.isolated.length > 1 ? 's' : '') + ' on ' + list(P.isolated), d: 'No neighbour pawn can defend it, and the square in front is a blockade square.' });
  if (P.doubled.length) W.push({ t: 'Doubled pawns on ' + list(P.doubled), d: 'Hard to defend and they don\'t control as many squares.' });
  if (P.backward.length) W.push({ t: 'Backward pawn on ' + list(P.backward), d: 'It can\'t advance safely and the square in front is weak.' });
  if (P.islands >= 3) W.push({ t: P.islands + ' pawn islands', d: 'More islands means more targets to defend.' });
  if (f.holes.length && (g.count.n || g.count.b)) W.push({ t: 'Weak squares: ' + list(f.holes.slice(0, 3)), d: 'Your pawns can no longer cover them, so enemy pieces can settle there.' });
  // pieces
  if (f.outposts.length) S.push({ t: 'Outpost' + (f.outposts.length > 1 ? 's' : '') + ' on ' + list(f.outposts), d: 'Supported by a pawn and impossible to chase with enemy pawns.' });
  if (f.rooks7.length) S.push({ t: 'Rook on the 7th rank', d: 'Attacks pawns from behind and cuts off the king.' });
  if (f.rooksOpen.length) S.push({ t: 'Rook on an open file (' + list(f.rooksOpen) + ')', d: 'Controls the file and can invade.' });
  else if (f.rooksHalf.length) S.push({ t: 'Rook on a half-open file (' + list(f.rooksHalf) + ')', d: 'Pressure against the pawn at the end of the file.' });
  if (f.badBishops.length) W.push({ t: 'Bad bishop on ' + list(f.badBishops), d: 'Its own pawns sit on its colour and block it.' });
  const lowMob = f.lowMob.filter(x => !f.badBishops.includes(x.s));
  if (lowMob.length) W.push({ t: 'Passive ' + list(lowMob.slice(0, 2).map(x => NAME[x.type] + ' on ' + x.s)), d: 'Only ' + lowMob[0].mv + ' legal move' + (lowMob[0].mv === 1 ? '' : 's') + '; find it a better square.' });
  if (f.undeveloped.length >= 2 && F.phase !== 'endgame') W.push({ t: f.undeveloped.length + ' minor pieces undeveloped', d: 'Still on the back rank.' });
  if (f.enPrise.length) W.push({ t: 'Under attack: ' + list(f.enPrise.slice(0, 2).map(x => NAME[x.type] + ' on ' + x.s)), d: 'Attacked more times than it is defended, or by a cheaper piece.' });
  else if (f.loose.length) W.push({ t: 'Loose piece' + (f.loose.length > 1 ? 's' : '') + ': ' + list(f.loose.slice(0, 3).map(s => NAME[(F.ch.get(s) || { type: 'p' }).type] + ' on ' + s)), d: 'Undefended pieces are the raw material of tactics.' });
  // activity
  if (f.mobility >= g.mobility * 1.25 && f.mobility - g.mobility >= 6) S.push({ t: 'More active pieces', d: f.mobility + ' legal moves vs ' + g.mobility + '.' });
  if (f.space >= g.space + 4) S.push({ t: 'More space', d: 'Controls ' + f.space + ' squares in the enemy half vs ' + g.space + '.' });
  if (f.center >= g.center + 3) S.push({ t: 'Central control', d: 'Covers d4/e4/d5/e5 more often.' });
  if (F.phase === 'opening' && g.undeveloped.length - f.undeveloped.length >= 2) S.push({ t: 'Development lead', d: 'More pieces in play.' });
  if (g.kingDanger >= 18 && f.kingAttackers !== undefined) S.push({ t: 'Attacking chances', d: 'The enemy king has weak cover.' });
  return { strengths: S, weaknesses: W };
}
function describePosition(fen) {
  const F = features(fen); if (!F) return null;
  const me = F.turn, op = other(me);
  const sides = { w: describeSide(F, 'w'), b: describeSide(F, 'b') };
  const steps = [];
  const dm = F[me].material - F[op].material;
  steps.push({ h: 'Count the material', p: dm === 0 ? 'Material is level (' + F.w.material + ' each).' : SIDE[dm > 0 ? me : op] + ' is up ' + matWords(Math.abs(dm)) + '.' });
  const kd = F[op].kingDanger - F[me].kingDanger;
  steps.push({ h: 'Compare the kings', p: Math.abs(kd) < 6 ? 'Both kings are about equally safe' + (Math.max(F.w.kingDanger, F.b.kingDanger) >= 18 ? ', and both are exposed, so tactics are likely.' : '.') : SIDE[kd > 0 ? op : me] + '\'s king is the weaker one' + (F[kd > 0 ? op : me].openNearKing.length ? ', with the ' + list(F[kd > 0 ? op : me].openNearKing) + ' next to it' : '') + '. ' + (kd > 0 ? 'That is where ' + SIDE[me] + ' should look first.' : SIDE[me] + ' must check threats before anything else.') });
  const targets = F[op].enPrise.map(x => NAME[x.type] + ' on ' + x.s).concat(F[op].loose.filter(s => !F[op].enPrise.some(x => x.s === s)).map(s => 'piece on ' + s)).slice(0, 3);
  steps.push({ h: 'Scan forcing moves (checks, captures, threats)', p: SIDE[me] + ' has ' + F[me].checks.length + ' check' + (F[me].checks.length === 1 ? '' : 's') + ' and ' + F[me].captures.length + ' capture' + (F[me].captures.length === 1 ? '' : 's') + '.' + (targets.length ? ' Targets: ' + list(targets) + '.' : ' No loose enemy pieces, so the solution may be a quiet move.') });
  const wOp = sides[op].weaknesses.filter(x => !/Down/.test(x.t)).map(x => x.t.toLowerCase());
  const wMe = sides[me].weaknesses.filter(x => !/Down/.test(x.t)).map(x => x.t.toLowerCase());
  steps.push({ h: 'Find the weaknesses', p: (wOp.length ? SIDE[op] + ': ' + list(wOp.slice(0, 3)) + '. ' : SIDE[op] + ' has no obvious static weaknesses. ') + (wMe.length ? SIDE[me] + ': ' + list(wMe.slice(0, 3)) + '.' : '') });
  steps.push({ h: 'Compare piece activity', p: SIDE[me] + ' has ' + F[me].mobility + ' legal moves vs ' + F[op].mobility + ' for ' + SIDE[op] + '.' + (F[me].lowMob.length ? ' Worst piece: ' + NAME[F[me].lowMob[0].type] + ' on ' + F[me].lowMob[0].s + '.' : '') });
  let plan;
  if (F[op].kingDanger >= 18) plan = 'Attack: bring more pieces to the king and calculate forcing lines first.';
  else if (F[me].kingDanger >= 18) plan = 'Defend first: neutralise the threats to your king, then counterattack.';
  else if (F[me].pawns.passed.length && F.phase === 'endgame') plan = 'Push the passed pawn with king and pieces in support.';
  else if (F[op].pawns.isolated.length || F[op].pawns.backward.length) plan = 'Fix and attack the weak pawn' + ((F[op].pawns.isolated[0] || F[op].pawns.backward[0]) ? ' on ' + (F[op].pawns.isolated[0] || F[op].pawns.backward[0]) : '') + '; occupy the square in front of it.';
  else if (dm >= 2) plan = 'Simplify: trade pieces, keep pawns, and remove counterplay.';
  else if (F[me].lowMob.length) plan = 'Improve your worst piece (the ' + NAME[F[me].lowMob[0].type] + ' on ' + F[me].lowMob[0].s + ') before committing.';
  else plan = 'Restrict the opponent\'s best piece and take space where you are stronger.';
  steps.push({ h: 'Choose a plan', p: plan });
  return { sides, steps, F };
}
function motifSentence(tags) {
  const use = tags.filter(t => t.tag !== 'Endgame Tactic' && t.detail);
  if (!use.length) return '';
  return use.slice(0, 3).map(t => t.tag + ': ' + t.detail).join('. ') + '.';
}
function materialAfter(fen, pv, n) {
  const c = load(fen); const me = c.turn(); const b0 = C.balance(c, me);
  for (const u of (pv || []).slice(0, n || 8)) if (!tryMove(c, u)) break;
  return C.balance(c, me) - b0;
}
/* what the moved piece newly attacks (for quiet moves) */
// An engaging line: every move with a few words on what it is for, so a variation reads like a coach talking
// ("19...Bh3, targeting the rook on f1; 20.Qxa7!?, sacrificing the exchange; 20...Bxf1, taking the exchange")
// rather than a bare list of moves. Built from the board only: captures and recaptures, sacrifices, checks,
// new threats, and what the move does (intents).
const INTENT_WORDS = { attack: 'bringing a piece toward the king', initiative: 'seizing the initiative', risk: 'sharpening the game', prophylaxis: 'a quiet move that stops the opponent\'s idea', structure: 'fixing the pawn structure', space: 'gaining space', activity: 'activating a piece', simplify: 'trading down', safety: 'making the king safe', tension: 'keeping the tension' };
// Two board facts a line note can state with confidence:
// pinAt: the bishop, rook or queen on s pins an enemy piece to a more valuable one behind it (the king or queen
// counts, a rook behind a minor too), e.g. a bishop on g4 pinning a knight on f3 to the queen on d1.
const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] }; DIRS.q = DIRS.b.concat(DIRS.r);
const sqAt = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8 ? 'abcdefgh'[f] + (r + 1) : null;
function pinAt(ch, s) {
  const p = ch.get(s); if (!p || !DIRS[p.type]) return null;
  const f0 = s.charCodeAt(0) - 97, r0 = +s[1] - 1;
  for (const [df, dr] of DIRS[p.type]) {
    let f = f0 + df, r = r0 + dr, first = null;
    for (let t = sqAt(f, r); t; f += df, r += dr, t = sqAt(f, r)) {
      const q = ch.get(t); if (!q) continue;
      if (q.color === p.color) break;
      if (!first) { first = { sq: t, type: q.type }; if (q.type === 'k') break; continue; }
      const worth = q.type === 'k' ? 99 : VAL[q.type];
      if (first.type !== 'p' && worth > VAL[first.type] && (q.type === 'k' || worth > VAL[p.type])) return { pinned: first, behind: { sq: t, type: q.type } };
      break;
    }
  }
  return null;
}
// pawnThreat: the pawn on s can step forward next move onto a square that hits an enemy piece (not a pawn),
// e.g. f2-f4 preparing f5 against a queen on g6.
function pawnThreat(ch, s) {
  const p = ch.get(s); if (!p || p.type !== 'p') return null;
  const d = p.color === 'w' ? 1 : -1, f = s.charCodeAt(0) - 97, r = +s[1] - 1, to = sqAt(f, r + d);
  if (!to || ch.get(to) || r + d === 0 || r + d === 7) return null;
  const hit = [-1, 1].map(df => sqAt(f + df, r + 2 * d)).filter(Boolean).map(t => ({ sq: t, q: ch.get(t) })).filter(x => x.q && x.q.color !== p.color && x.q.type !== 'p' && x.q.type !== 'k').sort((a, b) => VAL[b.q.type] - VAL[a.q.type]);
  return hit.length ? { push: to, target: { sq: hit[0].sq, type: hit[0].q.type } } : null;
}
function annotateLine(fen, pv, max) {
  const ch = load(fen); if (!ch || !pv || !pv.length) return '';
  let n = +fen.split(' ')[5] || 1; const parts = [];
  let prevTo = null, prevCaptured = false;
  for (const u of pv.slice(0, max || 6)) {
    const before = ch.fen(), me = ch.turn();
    const m = tryMove(ch, u); if (!m) break;
    const num = me === 'w' ? n + '.' : n + '...';
    let note = '';
    const net = materialAfter(before, pv.slice(pv.indexOf(u), pv.indexOf(u) + 3), 3);
    if (/#/.test(m.san)) note = 'checkmate';
    else if (m.captured && prevCaptured && m.to === prevTo) note = 'recapturing';
    else if (net <= -2 && !/O-O/.test(m.san) && m.piece !== 'k') note = m.captured ? 'giving the ' + NAME[m.piece] + ' for ' + (m.captured === 'p' ? 'a pawn' : 'the ' + NAME[m.captured]) : 'offering the ' + NAME[m.piece];
    else if (m.captured) note = (VAL[m.captured] >= 5 ? 'snapping up the ' : 'taking the ') + NAME[m.captured];
    if (!note || /recapturing|taking/.test(note)) {
      const t = newThreats(before, u);
      if (t && t.mates && t.mates.length) note = (note ? note + ', and ' : '') + 'threatening mate';
      else if (/\+/.test(m.san)) note = (note ? note + ', ' : '') + 'with check';
      else if (t && t.targets && t.targets.length) note = (note ? note + ', and ' : '') + 'targeting ' + t.targets[0].replace(/ \(undefended\)/, '');
    }
    // a quiet move's purpose, only where it can be read off the board with confidence; otherwise no note at all
    // (a wrong reason is worse than none)
    if (!note && /O-O/.test(m.san)) note = 'castling the king to safety';
    // a pin or a pawn threat is a fact on the board: it beats a guess at the move's purpose
    if (!note) { const pn = pinAt(ch, m.to); if (pn) note = 'pinning the ' + NAME[pn.pinned.type] + ' on ' + pn.pinned.sq + ' to the ' + NAME[pn.behind.type] + (pn.behind.type === 'k' ? '' : ' on ' + pn.behind.sq); }
    if (!note && m.piece === 'p') { const pt = pawnThreat(ch, m.to); if (pt) note = 'preparing ' + pt.push + ', which would hit the ' + NAME[pt.target.type] + ' on ' + pt.target.sq; }
    if (!note && typeof C.intents === 'function') {
      const it = C.intents(before, u);
      if (it) {
        const z = C.zIntent ? C.zIntent(it.x) : it.x, top = Object.entries(z).sort((a, b) => b[1] - a[1])[0], k = top && top[1] > 0.8 ? top[0] : null;
        const dev = (m.piece === 'n' || m.piece === 'b') && (m.from[1] === '1' || m.from[1] === '8');
        if (k === 'attack') note = m.piece === 'p' ? 'pushing toward the king' : m.piece === 'k' ? 'bringing the king forward' : 'bringing the ' + NAME[m.piece] + ' toward the king';
        else if (k === 'safety' && m.piece === 'k') note = 'tucking the king away';
        else if (k === 'simplify' && m.piece === 'q' && it.x.simplify >= 0.6) note = 'offering a queen trade';
        else if (dev) note = 'developing the ' + NAME[m.piece];
        else if (k === 'space' && m.piece === 'p') note = 'gaining space';
        else if (k === 'activity' && 'nbrq'.includes(m.piece)) note = 'activating the ' + NAME[m.piece];
        else if (k === 'prophylaxis' && top[1] > 1.5) note = 'a quiet move that stops the opponent\'s idea';
      }
    }
    const mark = net <= -2 && /^giving the|^offering/.test(note) ? '!?' : '';
    parts.push(num + m.san + mark + (note ? ' (' + note + ')' : ''));
    prevTo = m.to; prevCaptured = !!m.captured;
    if (me === 'b') n++;
  }
  return parts.join(' ');
}
function newThreats(fen, uci) {
  const c0 = load(fen), c1 = load(fen); const m = tryMove(c1, uci); if (!m) return [];
  const me = c0.turn(), op = other(me);
  const t1 = load(C.withTurn(c1.fen(), me)), t0 = load(C.withTurn(fen, me));
  const hits = p => p ? p.moves({ verbose: true }).filter(x => x.captured) : [];
  const before = new Set(hits(t0).map(x => x.to));
  const out = [];
  for (const x of hits(t1)) {
    if (before.has(x.to) && x.from !== m.to) continue;
    const def = C.att(c1, x.to, op).length;
    const worth = VAL[x.captured] > VAL[x.piece];
    if (!def || worth) out.push((x.captured === 'p' ? 'the pawn' : 'the ' + NAME[x.captured]) + ' on ' + x.to + (!def ? ' (undefended)' : ''));
  }
  const checks = t1 ? t1.moves({ verbose: true }).filter(x => /#/.test(x.san)).map(x => x.san) : [];
  return { targets: [...new Set(out)].slice(0, 3), mates: checks.slice(0, 1), san: m.san };
}
/* explain why `bestUci` works (pv = full line starting with best) */
function explainBest(fen, bestLine, prevMove) {
  const pv = bestLine.pv || [];
  const tags = detectMotifs(fen, pv[0], pv.slice(1), { mate: bestLine.mate, wpBest: lineWP(bestLine), wpSecond: null, prevMove });
  const gain = materialAfter(fen, pv, 8);
  const bits = [];
  if (bestLine.mate != null && bestLine.mate > 0) bits.push('It forces mate in ' + bestLine.mate + '.');
  else if (gain >= 1) bits.push('The line wins ' + matWords(gain) + '.');
  const onlyQuiet = tags.length === 1 && (tags[0].tag === 'Quiet Move' || (tags[0].tag === 'Material Win' && gain < 1));
  const t = onlyQuiet ? '' : motifSentence(tags);
  if (t) bits.push(t);
  const th = newThreats(fen, pv[0]);
  if (th && th.mates && th.mates.length) bits.push(th.san + ' threatens mate with ' + th.mates[0] + '.');
  else if (th && th.targets && th.targets.length && (onlyQuiet || !gain)) bits.push(th.san + ' creates threats against ' + list(th.targets) + '.');
  // positional delta
  if (bits.length < 2 && !gain && !(bestLine.mate > 0)) {
    const F0 = features(fen); const c = load(fen); tryMove(c, pv[0]); const F1 = features(c.fen());
    const me = F0.turn, op = other(me);
    if (F1[op].mobility < F0[op].mobility - 4) bits.push('It takes away options: the opponent goes from ' + F0[op].mobility + ' to ' + F1[op].mobility + ' legal moves.');
    if (F1[op].kingHits > F0[op].kingHits + 1) bits.push('It adds pressure to the king (' + F0[op].kingHits + '→' + F1[op].kingHits + ' attacks on the king zone).');
    if (F1[me].enPrise.length < F0[me].enPrise.length) bits.push('It removes a piece from danger.');
    if (F1[me].outposts.length > F0[me].outposts.length) bits.push('It plants a piece on an outpost.');
    if (F1[me].rooksOpen.length > F0[me].rooksOpen.length) bits.push('It takes the open file.');
    if (F1[op].pawns.isolated.length + F1[op].pawns.doubled.length > F0[op].pawns.isolated.length + F0[op].pawns.doubled.length) bits.push('It damages the opponent\'s pawn structure.');
    if (!bits.length) bits.push('It keeps the evaluation at ' + fmtEval(bestLine.cp, bestLine.mate) + ' while every alternative lets the edge slip.');
  }
  const shown = (gain >= 1 || bestLine.mate > 0) ? tags : tags.filter(t => t.tag !== 'Quiet Move' && t.tag !== 'Material Win');
  return { tags: shown, text: bits.join(' '), line: annotateLine(fen, pv, 6) || lineText(fen, pv, 8), rawLine: lineText(fen, pv, 8) };
}
/* explain an attempted move. after = engine result in the position AFTER attempt (opponent POV) */
function explainAttempt(fen, attempt, after, bestLine, prevMove) {
  const wpBest = lineWP(bestLine);
  const wpTry = 100 - winPct(after.cp, after.mate);
  const loss = attempt === bestLine.pv[0] ? 0 : Math.max(0, wpBest - wpTry);
  const c = load(fen); const m = tryMove(c, attempt); const fenAfter = c.fen();
  const res = { loss, san: m ? m.san : attempt, wpBest, wpTry };
  if (loss < 3) { res.verdict = attempt === bestLine.pv[0] ? 'best' : 'good'; return res; }
  res.verdict = loss < 8 ? 'inaccurate' : loss < 18 ? 'mistake' : 'blunder';
  const ref = after.pv || [];
  const tags = ref.length ? detectMotifs(fenAfter, ref[0], ref.slice(1), { mate: after.mate, wpBest: winPct(after.cp, after.mate), prevMove: m && { to: m.to, captured: m.captured } }) : [];
  const lost = materialAfter(fenAfter, ref, 7); // material the opponent gains along the refutation
  const bits = [];
  const t = motifSentence(tags);
  if (after.mate != null && after.mate > 0) bits.push('It allows a forced mate in ' + after.mate + '.');
  if (t) bits.push('The reply ' + C.sanOf(fenAfter, ref[0]) + ' punishes it. ' + t);
  if (!(after.mate > 0) && lost >= 1) bits.push('At the end of the best line you are ' + matWords(lost) + ' down.');
  if (!t) {
    const c2 = load(fen); tryMove(c2, bestLine.pv[0]);
    const Fb = features(c2.fen()), Ft = features(fenAfter); const me = c.turn() === 'w' ? 'b' : 'w', op = other(me);
    if (Ft[me].kingDanger > Fb[me].kingDanger + 6) bits.push('It weakens your king (danger score ' + Fb[me].kingDanger + ' after the best move, ' + Ft[me].kingDanger + ' after yours).');
    if (Ft[me].enPrise.length > Fb[me].enPrise.length) bits.push('It leaves the ' + NAME[Ft[me].enPrise[0].type] + ' on ' + Ft[me].enPrise[0].s + ' insufficiently defended.');
    if (Ft[op].mobility > Fb[op].mobility + 5) bits.push('It frees the opponent\'s pieces (' + Fb[op].mobility + ' vs ' + Ft[op].mobility + ' legal moves).');
    if (Ft[me].pawns.isolated.length + Ft[me].pawns.doubled.length + Ft[me].pawns.backward.length > Fb[me].pawns.isolated.length + Fb[me].pawns.doubled.length + Fb[me].pawns.backward.length) bits.push('It creates a pawn weakness.');
    if (Ft[op].outposts.length > Fb[op].outposts.length) bits.push('It hands the opponent an outpost.');
    if (!bits.length) bits.push('It is too slow: the evaluation drops from ' + Math.round(wpBest) + '% to ' + Math.round(wpTry) + '% winning chances.');
  }
  res.refutation = ref.length ? lineText(fenAfter, ref, 7) : '';
  res.tags = tags; res.text = bits.join(' ');
  return res;
}

Object.assign(C, { AXIS_SPEC, isMessy, annotateLine, pinAt, pawnThreat, CHESSCOM, META, newThreats, THEMES, THEME_ORDER, STYLES, aggregate, metrics, skillList, strengthsWeaknesses, styleProfile, puzzleFocus, describePosition, explainBest, explainAttempt, openingName, matWords, mean, median });
})(typeof window !== 'undefined' ? window : globalThis);
