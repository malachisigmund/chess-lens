/* ---------- Play your coach ----------
   The coach plays real games with you, in its own style (its fitted layer picks among the engine's candidate moves)
   and at your level (a strength setting that loosens accuracy and depth). In teaching mode it stops you after a
   blunder and offers a takeback, gives hints in three steps (an idea, then the piece, then the move), and after the
   game it walks you through the key moments. You can also start from positions taken from your own games:
   your worst mistakes, wins you didn't convert, and bad positions to hold. */
const PLAY = { on: false, game: null, board: null, busy: false };
function playLevel() {
  const R = ensureReport(), s = coachState();
  return s.playLevel || (R && R.A.avgRating ? Math.round(R.A.avgRating / 50) * 50 : 1200);
}
// The coach's move at the chosen strength, in its own style: core3.js humanMove (how far it looks and how much it
// lets slip come from the strength; which move of that quality, from its layer, as on the Style tab).
// the move your coach would recommend here: its own style's pick among the near-best moves (see review.js styleBest)
// the coach's mood this game, for a coach that has moods (the Wildcard): drawn when the game starts
function moodTilt() { const G = PLAY.game; return G && G.mood ? G.mood.tilt : null; }
function coachBestLine(fen, lines) {
  const L = currentLayer(), p = L && lines && lines.length ? C.layerPick(fen, lines, L.id, { tilt: moodTilt() }) : null;
  return (p && lines.find(l => l.pv && l.pv[0] === p.uci)) || lines[0];
}
function coachMove(fen, lines, elo) {
  const L = currentLayer(), m = C.humanMove(fen, lines, { elo, layerId: L ? L.id : null, tilt: moodTilt() });
  return m ? m.uci : lines[0].pv[0];
}
// Positions from the games of the two players behind your style (the Train tab's "Think like" decisions: several
// moves were about equal and they chose theirs). After your first move the coach says what they played.
function gmStarts() {
  const L = currentLayer(); if (!L || !L.personality || !PACK) return [];
  return PACK.filter(p => p.kind === 'style' && L.personality.players.includes(p.star) && p.played)
    .map(p => ({ fen: p.fen, color: p.fen.split(' ')[1], label: 'A position from ' + C.playerName(p.star) + '\'s games', gm: { name: C.playerName(p.star), played: p.played, playedSan: p.playedSan } }));
}
function gmVerdict(gm, fen, u, loss) {
  if (u === gm.played) return 'That is exactly what ' + gm.name + ' played here. Now let\'s play it out.';
  const L = currentLayer(), f = L ? C.styleFit(fen, gm.played, L.id) : null;
  return gm.name + ' played ' + gm.playedSan + ' here' + (f && f.top ? ', ' + C.VALUE[f.top] : '') + '. ' + (loss <= 4 ? 'Yours is about as good, so we play on from yours.' : 'Yours costs a little more; keep ' + gm.playedSan + ' in mind as we play on.');
}
// training starts taken from the player's own analysed games
function trainingStarts() {
  const R = ensureReport(); if (!R) return { mistakes: [], convert: [], defend: [] };
  const mine = R.list.flatMap(g => g.recs.filter(r => r.side === g.meta.userColor && !r.forced).map(r => ({ r, g })));
  const pick = arr => arr.slice(0, 12).map(({ r, g }) => ({ fen: r.fen, color: g.meta.userColor, label: 'Move ' + r.fullmove + ' vs ' + g.meta.oppName + ' (' + dateStr(g.meta.endTime) + ')' }));
  return {
    mistakes: pick(mine.filter(x => x.r.loss >= 15).sort((a, b) => b.r.loss - a.r.loss)),
    convert: pick(mine.filter(x => x.r.wpBefore >= 80 && x.g.meta.result !== 'win').sort((a, b) => b.r.wpBefore - a.r.wpBefore)),
    defend: pick(mine.filter(x => x.r.wpBefore <= 25 && x.r.wpBefore >= 8 && x.r.fullmove >= 15).sort((a, b) => a.r.wpBefore - b.r.wpBefore))
  };
}
function coachLine(kind, extra) {
  const tc = theCoach(); const c = tc ? tc.c : { name: 'Coach', pushes: ['Play the position'], grading: { mode: 'mirror' } };
  const mode = c.grading ? c.grading.mode : 'mirror';
  const lines = {
    start: c.name + ': ' + (extra || 'Let\'s play.') + ' ' + c.pushes[Math.floor(Math.random() * c.pushes.length)] + '.',
    blunder: mode === 'exact' ? c.name + ': No. That loses ' + extra + '. Take it back and find better.' : mode === 'growth' ? c.name + ': Careful, that drops ' + extra + '. Want to try another move?' : mode === 'spirit' ? c.name + ': Keep the idea, but not like that: it gives away ' + extra + '. Find a sound way to play it?' : mode === 'pressure' ? c.name + ': That gives away ' + extra + '. When it gets hard, find the move that holds. Take it back?' : c.name + ': Hold on. That move gives away ' + extra + '. Take it back?',
    mistake: c.name + ': There was something better there. We\'ll look at it afterwards.',
    good: c.name + ': Good move.',
    end: c.name + ': ' + (extra || 'Good game.') + ' Let\'s look at the key moments.'
  };
  return lines[kind];
}
// In-game personality: the coach reacts to what you do and talks about its own plans, in character.
// Which moves it reacts to, and how, comes from its row's poles (attacking/positional, emotional/calm, studious/playful).
function moveKind(fenBefore, u, ply) {
  const ch = C.load(fenBefore); if (!ch) return null;
  const me = ch.turn(), mv = C.tryMove(ch, u); if (!mv) return null;
  const mat = c2 => { let t = 0; const V = { p: 1, n: 3, b: 3, r: 5, q: 9 }; c2.board().flat().forEach(x => { if (x) t += (x.color === me ? 1 : -1) * (V[x.type] || 0); }); return t; };
  const c0 = C.load(fenBefore), before = mat(c0);
  if (mv.san.startsWith('O-O-O')) return 'longCastle';
  if (mv.san.startsWith('O-O')) return 'castle';
  if (mv.piece === 'q' && ply < 14) return 'earlyQueen';
  if (/#/.test(mv.san)) return 'mate';
  if (/\+/.test(mv.san)) return 'check';
  const after = mat(ch); if (after < before - 1.5) return 'sacrifice';
  if (mv.captured) return 'capture';
  const back = me === 'w' ? mv.to[1] < mv.from[1] : mv.to[1] > mv.from[1];
  return back ? 'retreat' : 'quiet';
}
function reactTo(kind, loss) {
  const tc = theCoach(); if (!tc || !kind) return '';
  const c = tc.c, [att, emo, , stud] = tc.L.personality.ax, n = c.name + ': ';
  const hot = emo > 0, attacker = att > 0, playful = stud < 0;
  const say = {
    sacrifice: loss < 6 ? (attacker ? (hot ? 'YES. Now make it count!' : 'Good. Now finish what you started.') : 'Bold. I hope you\'ve counted that.') : (attacker ? 'Brave, but it doesn\'t quite hold.' : 'Material gone, and not much to show for it.'),
    longCastle: attacker ? 'Opposite sides? Now it\'s a race.' : 'Queenside. Brave choice.',
    earlyQueen: stud > 0 ? 'The queen, this early? Develop your pieces first.' : playful ? 'Queen out early. Cheeky. Let\'s see.' : '',
    check: attacker && loss < 6 ? (hot ? 'Check! Keep the pressure on!' : 'Check. Good, keep asking questions.') : '',
    retreat: !attacker && loss < 3 ? 'Patient. I like that.' : attacker && loss < 3 ? 'A step back. Fine, if it\'s to jump further.' : '',
    quiet: !attacker && loss < 2 ? (playful ? 'Quiet and sneaky. Nice.' : 'Solid. That\'s the move.') : '',
    capture: '', castle: '', mate: hot ? 'Checkmate! Beautiful!' : 'Checkmate. Well done.'
  }[kind];
  return say ? n + say : '';
}
function ownPlanLine(fen, u) {
  const tc = theCoach(); if (!tc) return '';
  const F0 = C.features(fen), it = F0 && C.intents(fen, u, F0); if (!it) return '';
  const z = C.zIntent(it.x), top = Object.entries(z).sort((a, b) => b[1] - a[1])[0];
  if (!top || top[1] < 1.2) return '';
  const hot = tc.L.personality.ax[1] > 0, n = tc.c.name + ': ';
  const lines = { attack: hot ? 'I\'m coming for your king.' : 'Your king looks a little lonely.', initiative: 'Your move. Can you answer that?', risk: 'Risky? Maybe. Let\'s find out.', prophylaxis: 'I know what you wanted to do. Not today.', structure: 'Look at those pawns. That will matter later.', space: 'A little more room for me.', activity: 'My pieces are waking up.', simplify: 'Let\'s trade down. I like this endgame.', safety: 'Safety first.', tension: 'I\'ll keep the tension. Your call.' };
  return lines[top[0]] ? n + lines[top[0]] : '';
}
async function playStart(opts) {
  const ch = C.load(opts.fen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); if (!ch) return;
  const you = opts.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : opts.color;
  PLAY.game = { gm: opts.gm || null, startFen: ch.fen(), fen: ch.fen(), you, elo: opts.elo, teach: opts.teach, label: opts.label || 'New game', moves: [], fens: [ch.fen()], evals: [], takebacks: 0, hints: 0, hintStep: 0, over: null, talk: coachLine('start', opts.gm ? 'A position from ' + opts.gm.name + '\'s games, where several moves were fine. Play the one you would choose, and I will tell you theirs.' : opts.label && opts.label !== 'New game' ? 'From your game: ' + opts.label + '.' : null) };
  const tc0 = theCoach(), moods = tc0 && tc0.c.moods;
  if (moods && moods.length) { PLAY.game.mood = moods[Math.floor(Math.random() * moods.length)]; PLAY.game.talk = tc0.c.name + ': ' + PLAY.game.mood.say + ' ' + PLAY.game.talk.replace(tc0.c.name + ': ', ''); }
  PLAY.on = true; renderPlay();
  await playTurn();
}
// evaluate the current position (shared by teaching checks, the coach's move choice and the post-game review)
async function evalNow(fen, depth, multipv) {
  const r = await Engine.analyse(fen, { depth, multipv });
  return r.lines.length ? r.lines : [{ cp: 0, mate: null, pv: [r.bestmove] }];
}
function evalRecord(lines) { const a = lines[0] || {}, b = lines[1]; return { cp: a.cp, mate: a.mate, best: a.pv && a.pv[0], pv: (a.pv || []).slice(0, 8), cp2: b ? b.cp : null, mate2: b ? b.mate : null, best2: b && b.pv ? b.pv[0] : null }; }
async function playTurn() {
  const G = PLAY.game; if (!G || G.over) return;
  const ch = C.load(G.fen); const term = C.terminalOf(ch);
  if (term || ch.isThreefoldRepetition && ch.isThreefoldRepetition()) return playEnd(term === 'mate' ? (ch.turn() === G.you ? 'loss' : 'win') : 'draw', term === 'mate' ? 'Checkmate.' : 'Draw.');
  const i = G.fens.length - 1;
  if (ch.turn() === G.you) {
    // analyse your position in the background, for teaching checks and hints
    PLAY.busy = false; renderPlay();
    if (!G.evals[i]) G.lines = evalNow(G.fen, 12, 5).then(l => { G.evals[i] = evalRecord(l); G.curLines = l; return l; }).catch(() => null);
    return;
  }
  PLAY.busy = true; renderPlay();
  try {
    // the coach's own view, only as deep as a player of this strength looks (not stored as the position's
    // evaluation: the review after the game evaluates every position properly)
    const lv = C.humanLevel(G.elo);
    const lines = await evalNow(G.fen, lv.depth, lv.lines);
    if (G !== PLAY.game) return;
    const u = coachMove(G.fen, lines, G.elo);
    G.coachLines = lines;
    const fenB = G.fen;
    applyMove(u);
    if (!G.talk && Math.random() < 0.18) G.talk = ownPlanLine(fenB, u);
  } catch (e) { G.talk = 'The engine stopped (' + e.message + '). Try "New game".'; PLAY.busy = false; renderPlay(); return; }
  PLAY.busy = false;
  await playTurn();
}
function applyMove(u) {
  const G = PLAY.game, ch = C.load(G.fen), m = C.tryMove(ch, u); if (!m) return false;
  G.moves.push(u); G.fen = ch.fen(); G.fens.push(G.fen); G.last = u; G.hintStep = 0;
  return true;
}
async function playUserMove(u) {
  const G = PLAY.game; if (!G || G.over || PLAY.busy) return;
  const ch = C.load(G.fen); if (ch.turn() !== G.you) return;
  const before = G.fen, i = G.fens.length - 1;
  const lines = G.lines ? await G.lines : null;
  if (!applyMove(u)) return;
  G.talk = ''; G.answer = null; G.compare = null;
  if (G.teach && lines && lines.length) {
    // how much did that move cost? evaluate the reply position quickly
    PLAY.busy = true; renderPlay();
    let after = null; try { after = await evalNow(G.fen, 12, 1); } catch (e) { }
    PLAY.busy = false;
    if (after && after.length) {
      const wBest = C.lineWP(lines[0]), wYou = 100 - C.lineWP(after[0]), loss = Math.max(0, wBest - wYou);
      const react = reactTo(moveKind(before, u, i), loss);
      if (u === coachBestLine(before, lines).pv[0]) G.talk = react && Math.random() < 0.6 ? react : Math.random() < 0.25 ? coachLine('good') : '';
      else if (loss >= 15) {
        const what = wBest >= 60 && wYou < 60 ? 'your advantage' : wYou < 30 ? 'the game' : Math.round(loss) + '% of your winning chances';
        G.pendingBlunder = { i, before, u, loss, what }; G.talk = coachLine('blunder', what); renderPlay(); return;
      } else if (loss >= 6) G.talk = coachLine('mistake');
      else if (react && Math.random() < 0.5) G.talk = react;
      if (G.gm && G.moves.length === 1 && loss < 15) G.talk = gmVerdict(G.gm, before, u, loss);
    }
  }
  renderPlay();
  await playTurn();
}
/* ---- questions mid-game, as you would ask a coach beside the board (COACH-BRIEF.md) ----
   Answers come from the board and Stockfish. "Do I have a tactic?" guides rather than tells: it says whether there
   is something and which piece to look at, and shows the move only if you ask. */
async function playAsk(kind) {
  const G = PLAY.game; if (!G || G.over || PLAY.busy) return;
  if (C.load(G.fen).turn() !== G.you) return;
  G.asks = (G.asks || 0) + 1; G.compare = null;
  const S = C.scan(G.fen), me = G.you, F = S.F[me];
  if (kind === 'threat') G.answer = { rows: [{ h: 'What they threaten', p: C.scanText(S) }] };
  else if (kind === 'king') {
    const bits = ['Your king is ' + S.kingMe.text + '.'];
    bits.push(S.theirChecks.length ? 'They have ' + (S.theirChecks.length === 1 ? 'one check: ' + S.theirChecks[0] : S.theirChecks.length + ' checks, like ' + S.theirChecks[0]) + '.' : 'They have no checks right now.');
    if (F.openNearKing.length) bits.push('Open lines next to it: ' + F.openNearKing.join(', ') + '.');
    if (F.kingAttackers.length) bits.push(F.kingAttackers.length + ' of their pieces aim at the squares around it.');
    if (S.theirMates.length) bits.push('Careful: ' + S.theirMates[0] + ' would be mate.');
    G.answer = { rows: [{ h: 'Is my king safe?', p: bits.join(' ') }] };
  } else if (kind === 'tactic') {
    G.answer = { rows: [{ h: 'Do I have a tactic?', p: 'Looking…' }] }; renderPlay();
    PLAY.busy = true;
    let lines = null; try { lines = G.curLines && G.curLines.length >= 2 ? G.curLines : await evalNow(G.fen, 14, 2); } catch (e) { }
    PLAY.busy = false;
    const best = lines && lines[0];
    if (!best || !best.pv || !best.pv.length) G.answer = { rows: [{ h: 'Do I have a tactic?', p: 'Stockfish is busy; ask again in a moment.' }] };
    else {
      const st = C.lineStory(G.fen, best.pv[0], best.pv.slice(1), 7), u = best.pv[0], pc = C.load(G.fen).get(u.slice(0, 2));
      const forcing = /x|\+|#/.test(C.sanOf(G.fen, u)), wins = best.mate > 0 || st.net >= 2 || st.deep.net >= 2;
      const reveal = { u, text: C.sanOf(G.fen, u) + ': ' + C.annotateLine(G.fen, best.pv, 6) + '.' };
      if (wins && forcing) G.answer = { rows: [{ h: 'Do I have a tactic?', p: 'Yes, there is something here' + (best.mate > 0 ? ': a forced mate' : ', and it wins material') + '. Look at your ' + C.NAME[pc.type] + '. Take your time and find it.' }], reveal };
      else if (wins) G.answer = { rows: [{ h: 'Do I have a tactic?', p: 'Not straight away. But one quiet move with your ' + C.NAME[pc.type] + ' sets something up that wins material a few moves later. Can you see what it prepares?' }], reveal };
      else { const T = C.triggers(G.fen); G.answer = { rows: [{ h: 'Do I have a tactic?', p: 'No: nothing wins material by force here. ' + (T.verdict === 'careful' ? T.say : 'This is a moment for a plan: improve your worst piece, or follow the idea you had.') }], reveal: null }; }
    }
  } else if (kind === 'compare') { G.compare = { picks: [] }; G.answer = { rows: [{ h: 'Compare two moves', p: 'Make the first move you are thinking about on the board. Nothing is played yet.' }] }; }
  renderPlay();
}
async function playComparePick(u) {
  const G = PLAY.game; if (!G || !G.compare) return;
  G.compare.picks.push(u);
  if (G.compare.picks.length === 1) { G.answer = { rows: [{ h: 'Compare two moves', p: 'First: ' + C.sanOf(G.fen, u) + '. Now make the second move you are thinking about.' }] }; renderPlay(); return; }
  const [a, b] = G.compare.picks; G.compare = null;
  G.answer = { rows: [{ h: 'Compare two moves', p: 'Checking ' + C.sanOf(G.fen, a) + ' against ' + C.sanOf(G.fen, b) + '…' }] }; renderPlay();
  PLAY.busy = true;
  try {
    const A = await afterMove(G.fen, a, 13), B = await afterMove(G.fen, b, 13);
    const [worse, better] = A.cp <= B.cp ? [A, B] : [B, A];
    const cmp = C.compareMoves(G.fen, worse, better), tc = theCoach();
    if (Math.abs(A.cp - B.cp) < 50) G.answer = { rows: [{ h: 'Compare two moves', p: 'Both are fine: about the same (' + C.stateWords(better.cp) + ' either way). Pick the one that fits your plan.' }, { h: cmp.mine.san, p: cmp.mine.line + '.' }, { h: cmp.better.san, p: cmp.better.line + '.' }] };
    else { const card = C.lessonCard(cmp, C.lensFor(tc.L.personality, tc.c), null); card.rows[0].h = cmp.mine.san + ', the weaker one'; card.rows[1].h = cmp.better.san + ', the better one'; G.answer = { rows: [{ h: 'Compare two moves', p: cmp.better.san + ' is better, by ' + cmp.gap.words + '.' }].concat(card.rows.slice(0, 4)) }; }
  } catch (e) { G.answer = { rows: [{ h: 'Compare two moves', p: 'Stockfish is busy; try again in a moment.' }] }; }
  PLAY.busy = false; renderPlay();
}
function playTakeback() {
  const G = PLAY.game; if (!G || PLAY.busy) return;
  // undo back to your last turn
  const ch0 = C.load(G.startFen);
  let n = G.moves.length;
  do { n--; } while (n > 0 && (C.load(G.fens[n]).turn() !== G.you));
  if (n < 0) return;
  G.moves = G.moves.slice(0, n); G.fens = G.fens.slice(0, n + 1); G.evals = G.evals.slice(0, n + 1); G.fen = G.fens[n]; G.last = G.moves[n - 1] || null;
  G.takebacks++; G.pendingBlunder = null; G.talk = 'Take your time.'; G.hintStep = 0; void ch0;
  G.lines = evalNow(G.fen, 12, 5).then(l => { G.evals[n] = evalRecord(l); G.curLines = l; return l; }).catch(() => null);
  renderPlay();
}
async function playHint() {
  const G = PLAY.game; if (!G || G.over || PLAY.busy) return;
  const lines = G.lines ? await G.lines : null; if (!lines || !lines.length) return;
  G.hints++; G.hintStep = Math.min(3, (G.hintStep || 0) + 1);
  const best = coachBestLine(G.fen, lines), u = best.pv[0], prev = G.moves[G.moves.length - 1] || null; G.hintLine = best;
  const ex = C.explainBest(G.fen, best, prev);
  const name = theCoach() ? theCoach().c.name : 'Coach';
  if (G.hintStep === 1) {
    const D = C.describePosition(G.fen), san = C.sanOf(G.fen, u);
    const forcing = D && D.steps ? D.steps.find(x => /forcing/i.test(x.h)) : null;
    G.talk = name + ': ' + (ex && ex.tags && ex.tags.length ? 'There is a ' + ex.tags[0].toLowerCase() + ' here. Find it.' : /[x+#]/.test(san) && forcing ? forcing.h + '. ' + forcing.p : 'No tactics needed. Which of your pieces is doing least, and what does your opponent want to do next?');
  } else if (G.hintStep === 2) { G.talk = name + ': The piece to move is the one I\'ve marked.'; }
  else { G.talk = name + ': ' + C.sanOf(G.fen, u) + '. ' + (ex ? ex.text : '') + ' The idea: ' + C.annotateLine(G.fen, best.pv, 4) + '.'; }
  renderPlay();
}
function playResign() { const G = PLAY.game; if (G && !G.over) playEnd('loss', 'You resigned.'); }
async function playEnd(result, how) {
  const G = PLAY.game; G.over = { result, how };
  G.talk = coachLine('end', how + (result === 'win' ? ' Well played.' : result === 'draw' ? '' : ''));
  renderPlay();
  // review: evaluate any positions we have not seen, then grade every move like the app's analysis does
  try {
    for (let i = 0; i < G.fens.length; i++) {
      if (G.evals[i]) continue;
      const ch = C.load(G.fens[i]), term = C.terminalOf(ch);
      G.evals[i] = term ? { terminal: term } : evalRecord(await evalNow(G.fens[i], 10, 2));
    }
    const recs = C.analyseGame({ moves: G.moves, startFen: G.startFen }, G.evals);
    const yours = recs.filter(r => r.side === G.you && !r.forced), theirs = recs.filter(r => r.side !== G.you && !r.forced);
    const acc = rs => rs.length ? C.gameAcc(rs.map(r => r.acc)) : null;
    G.review = { recs, yourAcc: acc(yours), coachAcc: acc(theirs), moments: yours.filter(r => r.loss >= 6).sort((a, b) => b.loss - a.loss).slice(0, 3) };
    // the better move shown for each moment is the coach's own pick (see coachBestLine)
    for (const m of G.review.moments) { try { const b = coachBestLine(m.fen, await evalNow(m.fen, 10, 5)); if (b && b.pv[0] && b.pv[0] !== m.uci) m.best = b.pv[0]; } catch (e) { } }
    const s = coachState(); s.playGames = (s.playGames || []).concat([{ at: Date.now(), result, elo: G.elo, you: G.you, label: G.label, acc: G.review.yourAcc, takebacks: G.takebacks, hints: G.hints, moves: G.moves.length }]).slice(-30); saveCoach(s);
  } catch (e) { G.review = { error: e.message }; }
  renderPlay();
}
// "Talk it over": the game goes through the same walkthrough as a Chess.com game (what went well, the moments,
// how it ended), with the facts in the coach's hands. It used to send a message in the player's voice ("I lost, my
// accuracy 92%…"), which small models then carried on as if they were the player.
function playDiscuss() {
  const G = PLAY.game; if (!G || !G.review || !G.review.recs) return;
  const tc = theCoach(), last = G.fens.length - 1, ev = G.evals[last] || {}, ch = C.load(G.fen);
  const sign = ch.turn() === G.you ? 1 : -1; // evaluations are from the side to move
  const endCp = ev.mate != null ? (ev.mate > 0 ? 10000 : -10000) * sign : ev.cp != null ? ev.cp * sign : null;
  PLAY.on = false;
  reviewStartGame({ key: 'play|' + Date.now(), recs: G.review.recs, meta: { training: true, userColor: G.you, endTime: Date.now(), result: G.over.result, how: G.over.how, resigned: /resigned/i.test(G.over.how || ''), oppName: tc ? tc.c.name : 'your coach', endCp, endFen: G.fen, endMove: +G.fen.split(' ')[5] || Math.floor(G.moves.length / 2) + 1, elo: G.elo } });
}
function renderPlay() {
  const body = $('#coachBody'); if (!body) return;
  const tc = theCoach(); if (!tc) { renderCoach(); return; }
  const G = PLAY.game, c = tc.c;
  if (!G) return;
  const ch = C.load(G.fen), yourTurn = ch.turn() === G.you && !G.over && !G.pendingBlunder;
  const hl = G.hintLine && G.hintLine.pv && G.hintLine.pv[0] ? G.hintLine : null;
  const hintSq = G.hintStep >= 2 && hl ? hl.pv[0].slice(0, 2) : null;
  const arrows = G.hintStep >= 3 && hl ? [{ u: hl.pv[0], c: '#3a8a3a' }] : [];
  const sanList = (() => { const c2 = C.load(G.startFen); const out = []; G.moves.forEach((u, k) => { const m = C.tryMove(c2, u); if (m) out.push((c2.turn() === 'b' ? (Math.floor(k / 2) + 1) + '. ' : '') + m.san); }); return out.join(' '); })();
  let html = '<div class="wrap"><div class="row" style="justify-content:space-between;align-items:center;margin-top:10px"><div><div class="note">Playing ' + esc(c.name) + ' · ' + esc(G.label) + ' · level ' + G.elo + (G.teach ? ' · teaching mode' : '') + '</div></div><button type="button" class="alt" id="plExit">Back to talking</button></div>' +
    '<div class="board" id="plBoard" style="max-width:520px;margin:10px auto"></div>' +
    '<p class="note" style="text-align:center">' + (G.over ? 'Game over: ' + esc(G.over.how) : PLAY.busy ? esc(c.name) + ' is thinking…' : yourTurn ? 'Your move (' + (G.you === 'w' ? 'White' : 'Black') + ')' : '') + '</p>' +
    (G.talk ? '<div class="msg co" style="margin:8px auto;max-width:560px"><div class="tx">' + esc(G.talk) + '</div></div>' : '') +
    (G.answer ? '<div style="max-width:560px;margin:8px auto">' + cardHTML({ rows: G.answer.rows }) + (G.answer.reveal && !G.answer.shown ? '<div class="row"><button type="button" class="alt" id="plShowMe">Show me</button></div>' : '') + '</div>' : '') +
    (yourTurn ? '<div class="chips" style="justify-content:center;max-width:560px;margin:6px auto">' + [['threat', 'What do they threaten?'], ['king', 'Is my king safe?'], ['tactic', 'Do I have a tactic?'], ['compare', 'Compare two moves']].map(([k, t]) => '<button type="button" class="alt chip" data-ask="' + k + '">' + t + '</button>').join('') + '</div>' : '') +
    (G.pendingBlunder ? '<div class="row" style="justify-content:center"><button type="button" class="go" id="plUndo">Take it back</button><button type="button" class="alt" id="plOn">Play on</button></div>' : '') +
    (!G.over ? '<div class="row" style="justify-content:center;margin:8px 0">' + '<button type="button" class="alt" id="plHint"' + (yourTurn ? '' : ' disabled') + '>Hint' + (G.hintStep ? ' (' + G.hintStep + '/3)' : '') + '</button>' + (G.teach ? '<button type="button" class="alt" id="plBack"' + (G.moves.length && !PLAY.busy ? '' : ' disabled') + '>Take back</button>' : '') + '<button type="button" class="alt" id="plResign">Resign</button></div>' : '') +
    '<p class="note" style="max-width:560px;margin:6px auto">' + esc(sanList) + '</p>';
  if (G.over) {
    const Rv = G.review;
    html += '<div class="card" style="max-width:560px;margin:10px auto"><h3>Debrief</h3>' + (!Rv ? '<p class="note">Reviewing the game…</p>' : Rv.error ? '<p class="note">The review stopped: ' + esc(Rv.error) + '</p>' :
      '<p>Your accuracy ' + (Rv.yourAcc != null ? Rv.yourAcc.toFixed(1) : '–') + ' · ' + esc(c.name) + ' (playing at ' + G.elo + ') ' + (Rv.coachAcc != null ? Rv.coachAcc.toFixed(1) : '–') + (G.takebacks ? ' · ' + G.takebacks + ' takebacks' : '') + (G.hints ? ' · ' + G.hints + ' hints' : '') + '</p>' +
      (Rv.moments.length ? '<p class="note">Your key moments: the position before each move, your move in red, the better move in green.</p>' + Rv.moments.map((m, k) => '<div style="margin:10px 0"><div class="board pm" data-k="' + k + '" style="max-width:300px"></div><p class="note">Move ' + m.fullmove + ': you played ' + esc(m.san) + ' (' + esc(m.cls) + ', −' + Math.round(m.loss) + '%). Better was ' + esc(C.annotateLine(m.fen, (G.evals[m.i] && G.evals[m.i].pv) || [m.best], 4)) + '.</p></div>').join('') : '<p>No real mistakes. Raise the level next time.</p>') +
      '<p class="note">Any questions about this game? ' + esc(c.name) + ' will go through it with you.</p><div class="row"><button type="button" class="go" id="plTalk">Talk it over with ' + esc(c.name) + '</button><button type="button" class="alt" id="plAgain">Play again</button></div>') + '</div>';
  }
  html += '</div>';
  body.innerHTML = html;
  PLAY.board = Board($('#plBoard'), { interactive: yourTurn, onMove: u => G.compare ? playComparePick(u) : playUserMove(u) });
  PLAY.board.set(G.fen, { orient: G.you, last: G.last, arrows, hint: hintSq });
  if (G.over && G.review && G.review.moments) body.querySelectorAll('.board.pm').forEach(el => { const m = G.review.moments[+el.dataset.k]; const b = Board(el); b.set(m.fen, { orient: G.you, arrows: [{ u: m.uci, c: '#c8372d' }, { u: m.best, c: '#3a8a3a' }] }); });
  const on = (id, f) => { const el = $('#' + id); if (el) el.onclick = f; };
  on('plExit', () => { PLAY.on = false; renderCoach(); });
  on('plHint', playHint); on('plBack', playTakeback); on('plResign', playResign);
  on('plUndo', playTakeback); on('plOn', () => { G.pendingBlunder = null; G.talk = ''; renderPlay(); playTurn(); });
  on('plTalk', playDiscuss);
  body.querySelectorAll('[data-ask]').forEach(el => el.onclick = () => playAsk(el.dataset.ask));
  on('plShowMe', () => { const A = G.answer; if (!A || !A.reveal) return; A.shown = true; A.rows.push({ h: 'The move', p: A.reveal.text }); renderPlay(); PLAY.board.setArrows([{ u: A.reveal.u, c: '#3a8a3a' }]); });
  if (G.answer && G.answer.shown && G.answer.reveal) PLAY.board.setArrows([{ u: G.answer.reveal.u, c: '#3a8a3a' }]); on('plAgain', () => playStart({ color: G.you, elo: G.elo, teach: G.teach }));
}
function playSetupHTML(c) {
  const T = trainingStarts(), lvl = playLevel();
  const opt = (k, arr, label) => arr.length ? '<option value="' + k + '">' + esc(label) + ' (' + arr.length + ')</option>' : '';
  const s = coachState(), pg = (s.playGames || []).slice(-5);
  return '<div class="card" style="margin:10px 0"><h3 style="margin-top:0">Play ' + esc(c.name) + '</h3><p class="note">' + esc(c.name) + ' plays in its own style at the level you set. In teaching mode it stops you after a blunder, gives hints when you ask (an idea, then the piece, then the move), and goes over the game with you afterwards.</p>' +
    '<div class="row"><label>Start <select id="plFrom"><option value="new">A new game</option>' + opt('mistakes', T.mistakes, 'Your worst mistakes, replayed') + opt('convert', T.convert, 'Wins you didn\'t convert') + opt('defend', T.defend, 'Bad positions to hold') + opt('gm', gmStarts(), gmLabel()) + '</select></label>' +
    '<label>You play <select id="plColor"><option value="w">White</option><option value="b">Black</option><option value="random">Random</option></select></label></div>' +
    '<div class="row"><label>Level <input type="range" id="plElo" min="400" max="2800" step="50" value="' + lvl + '"> <b id="plEloV">' + lvl + '</b></label><label><input type="checkbox" id="plTeach" checked> Teaching mode</label></div>' +
    '<button type="button" class="go" id="plGo">Start</button>' +
    (pg.length ? '<p class="note" style="margin-top:10px">Recent games with ' + esc(c.name) + ': ' + pg.map(g => (g.result === 'win' ? 'won' : g.result === 'draw' ? 'drew' : 'lost') + ' at ' + g.elo + (g.acc != null ? ' (' + g.acc.toFixed(0) + '%)' : '')).join(', ') + '.</p>' : '') + '</div>';
}
const gmLabel = () => { const L = currentLayer(); return L && L.personality ? 'Positions from ' + L.personality.players.map(k => C.playerName(k)).join(' and ') + '\'s games' : 'Master positions'; };
function wirePlaySetup() {
  const el = $('#plElo'); if (!el) return;
  // the master positions come with the pack, loaded on first use
  if (!PACK) loadPack().then(() => { const sel = $('#plFrom'), n = gmStarts().length; if (sel && n && !sel.querySelector('option[value="gm"]')) sel.insertAdjacentHTML('beforeend', '<option value="gm">' + esc(gmLabel()) + ' (' + n + ')</option>'); });
  el.oninput = () => { $('#plEloV').textContent = el.value; };
  $('#plGo').onclick = () => {
    const from = $('#plFrom').value, elo = +el.value, teach = $('#plTeach').checked;
    const s = coachState(); s.playLevel = elo; saveCoach(s);
    if (from === 'new') return playStart({ color: $('#plColor').value, elo, teach });
    const T = from === 'gm' ? gmStarts() : trainingStarts()[from]; if (!T.length) return; const p = T[Math.floor(Math.random() * T.length)];
    playStart({ fen: p.fen, color: p.color, elo, teach, label: p.label, gm: p.gm });
  };
}
