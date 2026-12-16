/* ---------- Going through a game with your coach ----------
   Built on COACH-BRIEF.md. One game, start to finish:
   1. What went well, honestly (accuracy against their, how long you were ahead, your best moment).
   2. The key moments, one at a time. At each:
      - the coach asks its own question about what you were going for (quick answers, or your own words);
      - coaches who teach by doing let you find the better move yourself first; the others show it;
      - then the side-by-side from the explainer (src/explain.js): your move and what it leads to, the better move
        and what it does about it, why the gap is that big, tactic or keep-it-simple, what to notice or calculate
        (by how the archetype thinks), and the habit;
      - both lines can be played out on the board, or played for real against the coach;
      - the coach's own "your turn" closes the moment.
   3. The habits from the game; pick one to work on.
   Everything chess-related comes from Stockfish and the board. The model is only used if you choose to talk it over. */
const REVIEW = { on: false };

function reviewLens() { const tc = theCoach(); return tc ? C.lensFor(tc.L.personality, tc.c) : C.lensFor(null, null); }
// Which moments get a lesson: the biggest blunders always (the facts come first), then the ones that matter most
// for the player's own style: a move of their kind that did not hold (an overreach), or their kind of move missed.
// Those count 40% more than a plain mistake of the same size, and a missed move of their kind is worth a lesson
// from a smaller loss (5 instead of 8).
function reviewMoments(g) {
  const me = g.meta.userColor, tc = theCoach(), lay = tc && tc.L ? tc.L.id : null;
  const cands = g.recs.filter(r => r.side === me && !r.forced && r.best && r.uci !== r.best && r.loss >= 5).map(r => {
    const t = lay ? C.styleTag(r.fen, r.uci, r.best, lay, r.loss) : null;
    return Object.assign({}, r, { styleTag: t ? t.kind : null, pri: r.loss * (t ? 1.4 : 1) });
  });
  const big = cands.filter(r => r.loss >= 20).sort((a, b) => b.loss - a.loss).slice(0, 2);
  const rest = cands.filter(r => !big.includes(r) && (r.loss >= 8 || r.styleTag === 'missed-own')).sort((a, b) => b.pri - a.pri);
  return big.concat(rest).slice(0, 4).sort((a, b) => a.i - b.i);
}
// The player's style over a game: moves that were their kind of chess and held up, and ones that went too far;
// and the same over their last ten games, so progress is measured in their own terms.
const STYLE_CACHE = new Map();
function styleLine(g) {
  const tc = theCoach(); if (!tc || !tc.L) return null;
  const lay = tc.L.id, m = C.styleMarkers(g, lay);
  const ex = m.sound.slice().sort((a, b) => b.f.fit - a.f.fit)[0];
  let t = ex ? 'Played your way: ' + m.sound.length + ' move' + (m.sound.length > 1 ? 's' : '') + ' that were your kind of chess and held up, like ' + ex.r.fullmove + (ex.r.side === 'b' ? '...' : '. ') + ex.r.san + ' (' + C.VALUE[ex.f.top] + ').' : 'Your style barely showed: no move of yours both fit it and held up.';
  if (m.over.length) t += ' ' + m.over.length + ' went too far: your kind of move, but it did not hold.';
  STYLE_CACHE.set(lay + '|' + g.key, { s: m.sound.length, o: m.over.length });
  return t;
}
function styleTrend(skipKey) {
  const tc = theCoach(); if (!tc || !tc.L) return null;
  const lay = tc.L.id, gs = reviewGames().filter(x => x.key !== skipKey && !(x.meta && x.meta.training)).slice(0, 10);
  if (gs.length < 3) return null;
  let s = 0, o = 0;
  for (const x of gs) { const k = lay + '|' + x.key; let v = STYLE_CACHE.get(k); if (!v) { const m = C.styleMarkers(x, lay); v = { s: m.sound.length, o: m.over.length }; STYLE_CACHE.set(k, v); } s += v.s; o += v.o; }
  return { n: gs.length, sound: s / gs.length, over: o / gs.length };
}
function sideAcc(g, side) { const a = g.recs.filter(r => r.side === side).map(r => r.acc); return a.length ? C.gameAcc(a) : null; }
// what went well, honestly: only things that are true, and the bad news said plainly when there is little good
function wentWell(g) {
  const me = g.meta.userColor, op = me === 'w' ? 'b' : 'w';
  const mine = g.recs.filter(r => r.side === me), out = [];
  const ya = sideAcc(g, me), oa = sideAcc(g, op);
  if (ya != null) out.push('Accuracy ' + ya.toFixed(0) + '%' + (oa != null ? ' against their ' + oa.toFixed(0) + '%' : '') + (ya >= 85 ? (mine.length >= 12 ? ': a clean game for long stretches.' : ': clean while it lasted.') : ya >= 75 ? ': solid, with a few holes.' : ': a rough one, and that\'s fine: rough games teach the most.'));
  const ahead = mine.filter(r => r.wpBefore >= 60).length;
  if (mine.length && ahead / mine.length >= 0.4) out.push('You were ahead for ' + ahead + ' of your ' + mine.length + ' moves' + (ahead / mine.length >= 0.7 ? ', in control most of the game.' : '.'));
  const best = mine.filter(r => r.cls === 'Brilliant' || r.cls === 'Great').concat(mine.filter(r => r.opp && r.opp.found && r.opp.kind === 'tactic'));
  // the labels in human terms: Brilliant is a sacrifice that works, Great the only move that keeps it good
  if (best.length) { const b = best[0]; out.push('Best moment: move ' + b.fullmove + ', ' + b.san + (b.cls === 'Brilliant' ? ' (Brilliant): you gave up material for it, and it worked' : b.cls === 'Great' ? ' (Great): the only move that kept your position this good; everything else was clearly worse' : ', where you found the tactic') + '.'); }
  const phases = {}; for (const r of mine) (phases[r.phase] = phases[r.phase] || []).push(r.acc);
  const ph = Object.entries(phases).filter(([, a]) => a.length >= 5).map(([p, a]) => [p, C.gameAcc(a)]).sort((a, b) => b[1] - a[1]);
  if (ph.length >= 2 && ph[0][1] - ph[ph.length - 1][1] >= 8) out.push('Your strongest phase was the ' + ph[0][0] + ' (' + ph[0][1].toFixed(0) + '%); the ' + ph[ph.length - 1][0] + ' (' + ph[ph.length - 1][1].toFixed(0) + '%) is where it slipped.');
  return out;
}
function reviewGames() {
  const R = ensureReport(); if (!R) return [];
  return R.list.slice().sort((a, b) => (b.meta.endTime || 0) - (a.meta.endTime || 0)).slice(0, 20);
}
function reviewStart(key) {
  const g = reviewGames().find(x => x.key === key) || reviewGames()[0]; if (!g) return;
  reviewStartGame(g);
}
// also used for a game just played against the coach (play.js builds the same shape: meta + graded moves)
function reviewStartGame(g) {
  Object.assign(REVIEW, { on: true, g, key: g.key, moments: reviewMoments(g), k: -1, step: 'summary', intent: null, said: '', cmp: {}, best: {}, tries: 0, tryMsg: '', view: null, habits: [] });
  renderReview();
}
function reviewExit() { REVIEW.on = false; renderCoach(); }
const RM = () => REVIEW.moments[REVIEW.k];

// free words to a reason ("I was scared for my king" -> safety)
// "safe" on its own is about the piece that moved ("back to safety"); it is about the king only when the king
// or castling is named. Words that match nothing are kept as their own reason, not turned into "not sure".
function intentFromText(t) {
  t = (t || '').toLowerCase();
  if (/didn'?t see|did not see|missed|overlook|forgot|blunder/.test(t)) return 'missed';
  if (/\bking\b|castl/.test(t)) return /attack|mate|their king|his king|her king|opponent'?s king/.test(t) ? 'attack' : 'safety';
  if (/save|defend|protect|hanging|escape|\bsafe|safety|retreat|\bback\b|danger|attacked|threat|trapped|run away/.test(t)) return 'save';
  if (/attack|mate|give (?:a )?check|\bchecks?\b(?! (?:if|whether))|pressure|\bsac/.test(t)) return 'attack';
  if (/take|win|grab|free|material|pawn up/.test(t)) return 'material';
  if (/develop|get .*out|bring .*in/.test(t)) return 'develop';
  if (/push|space|advance/.test(t)) return 'push';
  if (/trade|exchange|swap|simplif/.test(t)) return 'trade';
  return 'own';
}
// the reason in their own words, when they typed one (a tapped choice needs no echo)
const ownWords = () => REVIEW.said && !C.INTENTS.some(x => x.label === REVIEW.said) ? REVIEW.said : '';

// the engine's view after a move, from the mover's side
async function afterMove(fen, uci, depth) {
  const ch = C.load(fen); if (!C.tryMove(ch, uci)) return null;
  if (ch.isGameOver()) return { uci, pv: [], cp: ch.isCheckmate() ? 10000 : 0, mate: ch.isCheckmate() ? 1 : null };
  const r = await Engine.analyse(ch.fen(), { depth: depth || 14, multipv: 1 });
  const l = r.lines[0] || { cp: 0, mate: null, pv: [] };
  return { uci, pv: l.pv || [], cp: l.mate != null ? (l.mate > 0 ? -10000 : 10000) : -l.cp, mate: l.mate != null ? -l.mate : null };
}
// The better move your coach shows is its own: among the moves about as good as the engine's top one, the one its
// style values most (layerPick, as on the Style tab). To the coach that IS the best move, and it says so; how it
// compares with the engine's single top choice is the Director's business, not the coach's. Never a move that
// gives anything away: layerPick only chooses inside the style's tolerance, and never crosses from winning to losing.
async function styleBest(m) {
  if (REVIEW.best[m.i]) return REVIEW.best[m.i];
  let u = m.best;
  try { const tc = theCoach(), r = await Engine.analyse(m.fen, { depth: 12, multipv: 5 }); const p = tc && r.lines.length ? C.layerPick(m.fen, r.lines, tc.L.id) : null; if (p && p.uci && p.uci !== m.uci) u = p.uci; } catch (e) { }
  return (REVIEW.best[m.i] = u);
}
const bestOf = m => REVIEW.best[m.i] || m.best;
async function momentCompare(m) {
  if (REVIEW.cmp[m.i]) return REVIEW.cmp[m.i];
  const [a, b] = [await afterMove(m.fen, m.uci), await afterMove(m.fen, await styleBest(m))];
  const cmp = a && b ? await C.compareMovesAsync(m.fen, a, b, Engine) : null;
  if (cmp) await feared(m.fen, cmp);
  REVIEW.cmp[m.i] = cmp; return cmp;
}
// The reply a player fears: taking the piece the better move put en prise. The engine often doesn't play it
// (it knows it loses), so its line never shows why the move is safe. Play the natural capture out instead, and say
// what their real best reply is.
async function feared(fen, cmp) {
  try {
    const bu = cmp.better.uci, cb = C.load(fen); if (!C.tryMove(cb, bu)) return;
    const caps = cb.moves({ verbose: true }).filter(x => x.to === bu.slice(2, 4) && x.captured).sort((x, y) => 'pnbrqk'.indexOf(x.piece) - 'pnbrqk'.indexOf(y.piece));
    if (!caps.length) return;
    const rc = caps[0].from + caps[0].to + (caps[0].promotion || '');
    if ((cmp.better.pv || [])[0] === rc) return; // the engine's own line already shows it
    const c2 = C.load(cb.fen()); C.tryMove(c2, rc);
    const r = await Engine.analyse(c2.fen(), { depth: 12, multipv: 1 }); const l = r && r.lines && r.lines[0]; if (!l || !l.pv) return;
    cmp.objectionLine = [bu, rc].concat(l.pv.slice(0, 8));
    if (cmp.better.pv && cmp.better.pv[0]) cmp.objectionNote = 'That is why they should not take: their best answer is ' + C.sanOf(cb.fen(), cmp.better.pv[0]) + '.';
  } catch (e) { }
}

// chess words in the card become tappable: tap to see what they mean
function withTerms(text) {
  let h = esc(text);
  for (const k of Object.keys(C.GLOSSARY).sort((a, b) => b.length - a.length)) {
    const re = new RegExp('\\b(' + k.replace(/[-/]/g, '.') + ')\\b', 'i');
    if (re.test(h)) { h = h.replace(re, '<button type="button" class="term" data-t="' + esc(k) + '">$1</button>'); }
  }
  return h;
}
function cardHTML(card) {
  return '<div class="lcard">' + card.rows.map(r => '<p><b>' + esc(r.h) + (/[?.!]$/.test(r.h) ? '' : '.') + '</b> ' + withTerms(r.p) + '</p>').join('') + '</div>';
}

// A resignation is a decision worth looking at: was the position really lost? Judged from the engine's view of the
// final position, from the player's side, in winning chances.
function resignNote(g) {
  if (!g.meta.resigned || g.meta.endCp == null) return null;
  const wp = C.winPct(g.meta.endCp, null), words = C.stateWords(g.meta.endCp), at = 'You resigned at move ' + g.meta.endMove;
  if (wp >= 40) return { playOn: true, text: at + ', but the position was not lost: the engine had you ' + words + '. Resigning a playable position is the one move that is certain to lose. Want to play on from there and see?' };
  if (wp >= 15) return { playOn: true, text: at + ', when you were worse (' + words + ') but not lost. Positions like that still turn around, especially against a human. Worth playing on next time.' };
  return { playOn: false, text: at + ', when you were ' + words + '. Fair enough: that one was gone.' };
}
function renderReview() {
  const body = $('#coachBody'); if (!body) return;
  const tc = theCoach(); if (!tc || !REVIEW.g) { REVIEW.on = false; renderCoach(); return; }
  const c = tc.c, g = REVIEW.g, lens = reviewLens(), me = g.meta.userColor;
  const head = '<div class="row" style="justify-content:space-between;align-items:center;margin-top:10px"><div><div class="note">Going through a game with ' + esc(c.name) + '</div><b>' + esc(g.meta.resigned ? 'Resigned' : g.meta.result === 'win' ? 'Won' : g.meta.result === 'draw' ? 'Drew' : 'Lost') + ' vs ' + esc(g.meta.oppName || '?') + (g.meta.training ? ' (training game)' : '') + ' · ' + esc(dateStr(g.meta.endTime)) + '</b></div><button type="button" class="alt" id="rvExit">Back to ' + esc(c.name) + '</button></div>';
  let h = '<div class="wrap">' + head;
  const step = REVIEW.step;
  if (step === 'summary') {
    const ww = wentWell(g), n = REVIEW.moments.length, end = resignNote(g), sty = styleLine(g);
    h += '<div class="card"><h3 style="margin-top:0">What went well</h3>' + (ww.length ? '<ul>' + ww.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<p>Honestly, not much went right in this one. That makes it a good game to learn from.</p>') +
      (sty ? '<h3>Your style</h3><p>' + esc(sty) + ' <span id="rvTrend"></span></p>' : '') +
      (end ? '<h3>How it ended</h3><p>' + esc(end.text) + '</p>' + (end.playOn ? '<div class="row"><button type="button" class="go" id="rvPlayOn">Play on from there vs ' + esc(c.name) + '</button></div>' : '') : '') +
      '<p>' + (n ? n + ' moment' + (n > 1 ? 's' : '') + ' cost you the most. We\'ll take them one at a time.' : g.meta.resigned ? 'No single move cost you much before that.' : g.meta.result === 'loss' ? 'No single move cost you much: this one slipped away a little at a time.' : 'No big mistakes in this game: nothing cost you more than a little.') + '</p>' +
      (n ? '<button type="button" class="go" id="rvNext">Start with move ' + REVIEW.moments[0].fullmove + '</button>' : '') + '</div>';
  } else if (step === 'end') {
    const hs = [...new Set(REVIEW.habits)], tcL = theCoach(), gms = tcL && tcL.L && tcL.L.personality ? tcL.L.personality.players.map(k => C.playerName(k)).join(' and ') : '';
    h += '<div class="card"><h3 style="margin-top:0">From this game</h3>' + (hs.length ? '<p>The habits that would have caught these moments:</p><ul>' + hs.map((x, i) => '<li>' + esc(x) + ' <button type="button" class="alt chip" data-hw="' + i + '">Work on this</button></li>').join('') + '</ul><p class="note">Pick one if you like. ' + esc(c.name) + ' will ask how it went after a few games. No pressure if you don\'t.</p>' : '') +
      (gms ? '<p>To practise your own way of playing: decisions from the games of ' + esc(gms) + ', the players behind your style, where several moves were fine and they picked theirs.</p>' : '') +
      '<div class="row"><button type="button" class="go" id="rvTalk">Talk it over with ' + esc(c.name) + '</button>' + (gms ? '<button type="button" class="alt" id="rvPractice">Practise like ' + esc(gms) + '</button>' : '') + '<button type="button" class="alt" id="rvExit2">Done</button></div></div>';
  } else {
    const m = RM(), cmp = REVIEW.cmp[m.i];
    h += '<div class="note" style="margin-top:8px">Moment ' + (REVIEW.k + 1) + ' of ' + REVIEW.moments.length + ' · move ' + m.fullmove + '</div>';
    h += '<div class="board" id="rvBoard" style="max-width:460px;margin:8px auto"></div>';
    if (REVIEW.view) h += '<div class="row" style="justify-content:center"><button type="button" class="alt" id="rvPrev">◀</button><span class="note" id="rvViewNote">' + esc(REVIEW.view.label) + '</span><button type="button" class="alt" id="rvFwd">▶</button><button type="button" class="alt" id="rvViewEnd">Back to the moment</button></div>';
    if (step === 'ask') {
      h += '<p>You played <b>' + esc(m.san) + '</b> here.</p><div class="msg co" style="max-width:none"><div class="who">' + esc(c.name) + '</div><div class="tx">' + esc(lens.ask) + '</div></div>' +
        '<div class="chips">' + C.intentChoices(m.fen, m.uci).map(x => '<button type="button" class="alt chip" data-in="' + x.key + '">' + esc(x.label) + '</button>').join('') + '</div>' +
        '<div class="row"><input id="rvSay" placeholder="Or say it in your own words" style="flex:1"><button type="button" class="go" id="rvSayGo">Tell ' + esc(c.name) + '</button></div>' +
        '<p class="note"><button type="button" class="alt" id="rvSkip">Skip, just show me</button></p>';
    } else if (step === 'try') {
      h += '<div class="msg co" style="max-width:none"><div class="who">' + esc(c.name) + '</div><div class="tx">' + esc(lens.tryPrompt.replace('{mine}', m.san)) + '</div></div>' +
        (REVIEW.tryMsg ? '<p>' + esc(REVIEW.tryMsg) + '</p>' : '<p class="note">Make the move on the board.</p>') +
        '<div class="row"><button type="button" class="alt" id="rvShow">Show me</button></div>';
    } else if (step === 'reveal') {
      if (!cmp) h += '<p class="note">' + esc(c.name) + ' is working through both moves with Stockfish…</p>';
      else {
        const card = C.lessonCard(cmp, lens, REVIEW.intent, ownWords());
        h += (REVIEW.tryMsg ? '<p>' + esc(REVIEW.tryMsg) + '</p>' : '') + cardHTML(card) +
          '<div class="row" style="margin-top:8px"><button type="button" class="alt" id="rvLineMine">Play out ' + esc(cmp.mine.san) + '</button><button type="button" class="alt" id="rvLineBest">Play out ' + esc(cmp.better.san) + '</button><button type="button" class="alt" id="rvPlay">Play it from here vs ' + esc(c.name) + '</button></div>' +
          '<div class="msg co" style="max-width:none;margin-top:10px"><div class="who">' + esc(c.name) + '</div><div class="tx">' + esc(REVIEW.k % 2 === 0 ? card.close : (lens.think === 'line' ? 'Before the next one: in this position, which captures and checks would you have listed first? A few words is enough.' : 'Before the next one: looking at this position now, what would have caught your eye first? A few words is enough.')) + '</div></div>' +
          '<div class="row"><input id="rvAns" placeholder="Answer ' + esc(c.name) + ' (optional)" style="flex:1"><button type="button" class="alt" id="rvAnsGo">Send</button></div>' +
          '<div class="row" style="margin:10px 0 24px"><button type="button" class="go" id="rvNext">' + (REVIEW.k + 1 < REVIEW.moments.length ? 'Next moment' : 'Finish') + '</button></div>';
      }
    }
  }
  h += '</div>';
  body.innerHTML = h;
  // the board
  const bel = $('#rvBoard');
  if (bel) {
    const m = RM(), cmp = REVIEW.cmp[m.i];
    const B = Board(bel, { interactive: step === 'try' && !REVIEW.view, onMove: u => reviewTry(u) });
    if (REVIEW.view) B.set(REVIEW.view.fens[REVIEW.view.ply], { orient: me, last: REVIEW.view.ply ? REVIEW.view.moves[REVIEW.view.ply - 1] : null });
    else B.set(m.fen, { orient: me, last: m.i > 0 ? g.recs[m.i - 1] && g.recs[m.i - 1].uci : null, arrows: step === 'reveal' && cmp ? [{ u: m.uci, c: '#c8372d' }, { u: bestOf(m), c: '#3a8a3a' }] : [] });
  }
  const on = (id, f) => { const el = $('#' + id); if (el) el.onclick = f; };
  on('rvExit', reviewExit); on('rvExit2', reviewExit);
  on('rvNext', reviewNext);
  const tr = $('#rvTrend'); if (tr) setTimeout(() => { const t = styleTrend(g.key); const el = $('#rvTrend'); if (el && t) el.textContent = 'Over your last ' + t.n + ' games: about ' + t.sound.toFixed(1) + ' a game that held, ' + t.over.toFixed(1) + ' that went too far.'; }, 30);
  on('rvPractice', () => { PENDING_LESSON = 'think_'; REVIEW.on = false; location.hash = 'train'; });
  body.querySelectorAll('[data-in]').forEach(el => el.onclick = () => reviewIntent(el.dataset.in, el.textContent));
  on('rvSayGo', () => { const t = $('#rvSay').value.trim(); if (t) reviewIntent(intentFromText(t), t); });
  on('rvSkip', () => reviewIntent(null, ''));
  on('rvShow', () => { REVIEW.tryMsg = ''; reviewReveal(); });
  on('rvLineMine', () => reviewView('mine')); on('rvLineBest', () => reviewView('better'));
  on('rvPrev', () => { if (REVIEW.view.ply > 0) { REVIEW.view.ply--; renderReview(); } });
  on('rvFwd', () => { if (REVIEW.view.ply < REVIEW.view.fens.length - 1) { REVIEW.view.ply++; renderReview(); } });
  on('rvViewEnd', () => { REVIEW.view = null; renderReview(); });
  on('rvPlayOn', () => { REVIEW.on = false; playStart({ fen: g.meta.endFen, color: me, elo: g.meta.elo || playLevel(), teach: true, label: 'Playing on from move ' + g.meta.endMove }); });
  on('rvPlay', () => { const m = RM(); REVIEW.on = false; playStart({ fen: m.fen, color: me, elo: playLevel(), teach: true, label: 'Move ' + m.fullmove + ' vs ' + (g.meta.oppName || '?') }); });
  on('rvAnsGo', () => reviewTalk($('#rvAns').value.trim()));
  on('rvTalk', () => reviewTalk(''));
  body.querySelectorAll('[data-hw]').forEach(el => el.onclick = () => { const hs = [...new Set(REVIEW.habits)]; const t = hs[+el.dataset.hw]; const s = coachState(); s.notebook.homework.push({ text: t, at: Date.now(), done: false, type: 'review', area: null, areaLabel: null, base: null, baseN: (ensureReport() || { A: { n: 0 } }).A.n }); saveCoach(s); el.textContent = 'Added to your notebook'; el.disabled = true; });
  body.querySelectorAll('.term').forEach(el => el.onclick = () => { const d = C.explainTerm(el.dataset.t); if (!d) return; const p = el.closest('p'); const ex = p.nextElementSibling; if (ex && ex.classList.contains('termdef')) { ex.remove(); return; } p.insertAdjacentHTML('afterend', '<p class="termdef note"><b>' + esc(d.term) + ':</b> ' + esc(d.text) + '</p>'); });
}

function reviewNext() {
  REVIEW.view = null; REVIEW.tryMsg = ''; REVIEW.tries = 0; REVIEW.intent = null; REVIEW.said = '';
  if (REVIEW.k + 1 >= REVIEW.moments.length) { REVIEW.step = 'end'; reviewSave(); renderReview(); return; }
  REVIEW.k++; REVIEW.step = 'ask'; renderReview();
  momentCompare(RM()).catch(() => { }); // start the engine work while they answer
}
function reviewIntent(key, said) {
  REVIEW.intent = key; REVIEW.said = said || '';
  if (reviewLens().reveal === 'try') { REVIEW.step = 'try'; renderReview(); }
  else reviewReveal();
}
async function reviewReveal() {
  REVIEW.step = 'reveal'; renderReview();
  const m = RM();
  try { await momentCompare(m); } catch (e) { REVIEW.tryMsg = 'Stockfish could not finish this one (' + e.message + '). Try again in a moment.'; }
  const cmp = REVIEW.cmp[m.i];
  if (cmp) { const card = C.lessonCard(cmp, reviewLens()); if (card && card.habit) REVIEW.habits.push(card.habit); }
  if (REVIEW.on && RM() === m) renderReview();
}
// their attempt at the better move: checked by the engine, judged against the best
async function reviewTry(u) {
  const m = RM(); REVIEW.tries++;
  REVIEW.tryMsg = 'Checking ' + C.sanOf(m.fen, u) + '…'; renderReview();
  try {
    const san = C.sanOf(m.fen, u);
    if (u === m.uci) { REVIEW.tries--; REVIEW.tryMsg = 'That is the move you played. Look for a different one.'; return renderReview(); }
    const best = await styleBest(m), b = await afterMove(m.fen, best, 12), t = u === best ? b : await afterMove(m.fen, u, 12);
    const lost = (C.winPct(b.cp, null) - C.winPct(t.cp, null));
    if (u === best || lost < 4) { REVIEW.tryMsg = (u === best ? 'Yes! ' + san + ' is the move.' : san + ' works too, about as well as ' + C.sanOf(m.fen, best) + '.') + ' Here is why it beats ' + m.san + '.'; return reviewReveal(); }
    // judged against both: the move they played (is it an improvement?) and the best (is there more?)
    const p = await afterMove(m.fen, m.uci, 12);
    const reply = t.pv[0] ? C.sanOf((() => { const c = C.load(m.fen); C.tryMove(c, u); return c.fen(); })(), t.pv[0]) : null;
    const wT = C.stateWords(t.cp), wP = C.stateWords(p.cp), wB = C.stateWords(b.cp), vs = t.cp - p.cp;
    const after = 'after ' + san + (reply ? ' and their best reply, ' + reply + ',' : '') + ' you are ' + wT;
    const verdict = vs >= 60 ? 'Better than ' + m.san + ': ' + after + (wT !== wP ? ' instead of ' + wP : '') + '.'
      : vs <= -60 ? 'Worse than ' + m.san + ', in fact: ' + after + '.'
      : 'About the same as ' + m.san + ': ' + after + '.';
    REVIEW.tryMsg = verdict + ' But there is a stronger move' + (wB !== wT ? ', one that keeps you ' + wB : '') + '. ' + (REVIEW.tries >= 2 ? 'Tap "Show me" whenever you like.' : 'One more try?');
  } catch (e) { REVIEW.tryMsg = 'Stockfish is busy; tap "Show me".'; }
  renderReview();
}
// step through a line on the board
function reviewView(which) {
  const m = RM(), cmp = REVIEW.cmp[m.i]; if (!cmp) return;
  const side = which === 'mine' ? cmp.mine : cmp.better;
  const moves = [side.uci].concat((which === 'mine' ? side.story : side.story) ? side.story.ev.slice(1).map(e => e.from + e.to) : []).slice(0, 7);
  const ch = C.load(m.fen), fens = [ch.fen()], ok = [];
  for (const u of moves) { if (!C.tryMove(ch, u)) break; fens.push(ch.fen()); ok.push(u); }
  REVIEW.view = { which, moves: ok, fens, ply: 1, label: (which === 'mine' ? 'Your move: ' : 'Better: ') + C.annotateLine(m.fen, ok, 7) };
  renderReview();
}
// open the chat with this moment (or the whole game) as the topic
function reviewTalk(text) {
  const m = REVIEW.step === 'reveal' ? RM() : null, cmp = m ? REVIEW.cmp[m.i] : null, g = REVIEW.g;
  const facts = [g.meta.training ? 'You are going through the training game they just played against you, which ' + (g.meta.resigned ? 'they resigned at move ' + g.meta.endMove : g.meta.result === 'win' ? 'they won' : g.meta.result === 'draw' ? 'was drawn' : 'they lost') + '. You were their opponent in it.' : 'You are going through their game vs ' + (g.meta.oppName || '?') + ' (' + g.meta.result + ') together.'];
  const end = resignNote(g); if (end) facts.push('How it ended: ' + end.text);
  const sl = styleLine(g); if (sl) facts.push('Their style in this game: ' + sl);
  // the chess of the moment travels as verified points (claims below), not as card text to re-read
  if (cmp) { const card = C.lessonCard(cmp, reviewLens(), REVIEW.intent); facts.push('The moment: move ' + m.fullmove + ', they played ' + m.san + '; better was ' + cmp.better.san + '. They have just read the lesson card on it, and you asked them: "' + card.close + '"'); if (REVIEW.said) facts.push('What they said they were going for: "' + REVIEW.said + '"'); }
  else facts.push('Habits from this game: ' + [...new Set(REVIEW.habits)].join(' | '));
  const habit = cmp ? (C.lessonCard(cmp, reviewLens(), REVIEW.intent) || {}).habit : null;
  COACH.context = { kind: 'walk', facts, habit, claims: cmp && cmp.u ? C.voiced(cmp.u) : [], show: m ? { fen: m.fen, orient: g.meta.userColor, arrows: [{ u: m.uci, c: '#c8372d' }, { u: bestOf(m), c: '#3a8a3a' }], caption: 'Move ' + m.fullmove + ': ' + m.san + ' (red), ' + C.sanOf(m.fen, bestOf(m)) + ' (green).' } : null };
  REVIEW.on = false; renderCoach();
  coachSay(text || (m ? 'About move ' + m.fullmove + ' (' + m.san + ')…' : 'Can we talk about that game?'));
}
// one line in the notebook, so the coach remembers the review in later conversations
function reviewSave() {
  const g = REVIEW.g, s = coachState();
  const day = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  s.notebook.past = (s.notebook.past || []).concat([{ at: Date.now(), text: day + ': went through the game vs ' + (g.meta.oppName || '?') + ' (moves ' + REVIEW.moments.map(m => m.fullmove + '. ' + m.san).join(', ') + '); habits: ' + [...new Set(REVIEW.habits)].slice(0, 3).join(' / ') }]).slice(-10);
  saveCoach(s);
}
// the entry card on the Coach tab
function reviewEntryHTML(c) {
  const gs = reviewGames(); if (!gs.length) return '';
  return '<div class="card" style="margin:10px 0"><h3 style="margin-top:0">Go through a game with ' + esc(c.name) + '</h3><p class="note">What went well, then the moments that cost you the most: what you were going for, the better move and why, and the habit that catches it.</p>' +
    '<div class="row"><select id="rvGame" style="max-width:340px">' + gs.map(g => '<option value="' + esc(g.key) + '">' + esc((g.meta.result === 'win' ? 'Won' : g.meta.result === 'draw' ? 'Drew' : 'Lost') + ' vs ' + (g.meta.oppName || '?') + ' · ' + dateStr(g.meta.endTime) + ' · ' + reviewMoments(g).length + ' moments') + '</option>').join('') + '</select><button type="button" class="go" id="rvGo">Start</button></div></div>';
}
function wireReviewEntry() { const b = $('#rvGo'); if (b) b.onclick = () => reviewStart($('#rvGame').value); }
// ?debug in the address exposes internals for testing and speed checks
if (/[?&]debug\b/.test(location.search)) window.CL = { STORE, Engine, DB, coachSystem, analystBrief, briefText, theCoach, coachSay, reviewMoment, replyCheck, COACH, ensureReport, coachState, REVIEW, reviewStart, reviewTry, intentFromText, PLAY, policyFor, openLesson, setLayerManual, playStart, lessonMood: m => { LESSON_MOOD = m; }, lesson: () => OVSTATE };
