/* Chess Lens core, part 3: move intents, swappable style layers, the chess personality test,
   and behavioural causes of mistakes. */
(function (G) {
'use strict';
const C = G.Core;
const { VAL, NAME, other, load, tryMove, features, lineWP, mean } = C;

/* ---------- move intents: what a move is trying to do ---------- */
const DIMS = ['attack', 'initiative', 'risk', 'prophylaxis', 'structure', 'space', 'activity', 'simplify', 'safety', 'tension'];
const DIM_LABEL = { attack: 'Attack the king', initiative: 'Seize the initiative', risk: 'Take risks / imbalance', prophylaxis: 'Prevent (prophylaxis)', structure: 'Pawn structure', space: 'Gain space', activity: 'Improve pieces', simplify: 'Simplify', safety: 'Safety first', tension: 'Keep tension' };
function weakCount(f) { return f.pawns.isolated.length + f.pawns.doubled.length + f.pawns.backward.length; }
function intents(fen, uci, F0) {
  const c0 = load(fen); if (!c0) return null;
  const me = c0.turn(), op = other(me);
  F0 = F0 || features(fen);
  const c1 = load(fen); const m = tryMove(c1, uci); if (!m) return null;
  const F1 = features(c1.fen());
  // for captures, judge structure after the likely recapture
  let F2 = F1;
  if (m.captured) {
    const rec = C.att(c1, m.to, op).map(sq => ({ sq, v: VAL[c1.get(sq).type] })).sort((a, b) => a.v - b.v)[0];
    if (rec) { const c2 = load(c1.fen()); const rm = c2.moves({ verbose: true }).find(mm => mm.from === rec.sq && mm.to === m.to); if (rm && tryMove(c2, C.toUci(rm))) F2 = features(c2.fen()); }
  }
  const x = {};
  const check = /[+#]/.test(m.san) ? 1 : 0;
  const kingWing = F0[op].kingSq ? (C.fOf(F0[op].kingSq) >= 4 ? 'k' : 'q') : null;
  const storm = m.piece === 'p' && !m.captured && kingWing && ((kingWing === 'k' && C.fOf(m.to) >= 5) || (kingWing === 'q' && C.fOf(m.to) <= 2)) && (me === 'w' ? C.rOf(m.to) >= 3 : C.rOf(m.to) <= 4) ? 1 : 0;
  x.attack = 0.25 * (F1[op].kingHits - F0[op].kingHits) + 0.04 * (F1[op].kingDanger - F0[op].kingDanger) + 0.5 * check + 0.6 * storm;
  const threats = F1[op].enPrise.length - F0[op].enPrise.length;
  x.initiative = 0.7 * check + (m.captured ? 0.4 : 0) + 0.6 * Math.max(0, threats) + 0.12 * (F1[me].checks.length - F0[me].checks.length);
  const sac = sacrificeQuick(c0, m);
  x.risk = (sac ? 1.2 : 0) + 0.04 * Math.max(0, F1[me].kingDanger - F0[me].kingDanger) + (C.material(c1).w !== C.material(c0).w || C.material(c1).b !== C.material(c0).b ? 0 : 0) + (imb(c1) && !imb(c0) ? 0.5 : 0) + 0.3 * Math.max(0, F1[me].enPrise.length - F0[me].enPrise.length);
  x.prophylaxis = 0.05 * (F0[op].mobility - F1[op].mobility) + 0.2 * (F0[op].checks.length - F1[op].checks.length) + 0.1 * (F0[op].captures.length - F1[op].captures.length) + 0.4 * (F0[me].enPrise.length - F1[me].enPrise.length);
  x.structure = 0.45 * (weakCount(F0[me]) - weakCount(F2[me])) + 0.45 * (weakCount(F2[op]) - weakCount(F0[op])) + 0.15 * (F0[me].holes.length - F2[me].holes.length);
  const adv = m.piece === 'p' && !m.captured && (me === 'w' ? C.rOf(m.to) >= 3 : C.rOf(m.to) <= 4) ? 1 : 0;
  x.space = 0.08 * (F1[me].space - F0[me].space) + 0.3 * adv;
  const worst = Object.entries(F0[me].pieceMob).filter(([s]) => { const p = c0.get(s); return p && 'nbrq'.includes(p.type); }).sort((a, b) => a[1] - b[1])[0];
  const dev = (m.piece === 'n' || m.piece === 'b') && C.rOf(m.from) === (me === 'w' ? 0 : 7) ? 1 : 0;
  x.activity = 0.04 * (F1[me].mobility - F0[me].mobility) + (worst && worst[0] === m.from ? 0.5 : 0) + 0.5 * (F1[me].outposts.length - F0[me].outposts.length) + 0.4 * (F1[me].rooksOpen.length + F1[me].rooksHalf.length * 0.5 - F0[me].rooksOpen.length - F0[me].rooksHalf.length * 0.5) + 0.4 * dev;
  const even = m.captured && Math.abs(VAL[m.captured] - VAL[m.piece]) <= 1 && C.att(c1, m.to, op).length > 0;
  x.simplify = (even ? 0.8 : 0) + (m.captured === 'q' && m.piece === 'q' ? 0.6 : 0) + (offersQueenTrade(c1, m, op) ? 0.6 : 0);
  const castle = m.flags && (m.flags.includes('k') || m.flags.includes('q')) ? 1 : 0;
  x.safety = 0.8 * castle + 0.05 * (F0[me].kingDanger - F1[me].kingDanger) + 0.2 * (F0[me].loose.length - F1[me].loose.length);
  const capsNow = F0[me].captures.length + F0[op].captures.length, capsAfter = F1[me].captures.length + F1[op].captures.length;
  x.tension = (m.captured && m.piece === 'p' && m.captured === 'p' ? -0.6 : 0) + (m.captured && !sac ? -0.3 : 0) + 0.06 * (capsAfter - capsNow);
  return { x, m, F0, F1, F2, sac };
}
function imb(ch) { const m = C.material(ch).cnt; const d = k => m.w[k] - m.b[k]; return d('q') !== 0 || d('r') !== 0 || (d('n') + d('b')) !== 0; }
function sacrificeQuick(c0, m) {
  if (m.piece === 'k') return false;
  const c1 = load(c0.fen()); tryMove(c1, C.toUci(m));
  const by = C.att(c1, m.to, other(c0.turn())); if (!by.length) return false;
  const minA = Math.min(...by.map(s => VAL[c1.get(s).type]));
  const gain = m.captured ? VAL[m.captured] : 0;
  const defended = C.att(c1, m.to, c0.turn()).length > 0;
  return VAL[m.piece] - gain >= 1 && (minA < VAL[m.piece] - gain || !defended) && VAL[m.piece] - gain >= (m.piece === 'p' ? 1 : 2);
}
function offersQueenTrade(c1, m, op) {
  if (m.piece !== 'q') return false;
  const by = C.att(c1, m.to, op); return by.some(s => c1.get(s).type === 'q');
}

/* plans a move allows, prevents and concedes */
function planNotes(fen, uci, info) {
  info = info || intents(fen, uci); if (!info) return null;
  const { m, F0, F1 } = info; const F2 = info.F2 || F1; const me = load(fen).turn(), op = other(me);
  const allows = [], prevents = [], concedes = [];
  const newChecks = F1[me].checks.filter(s => !F0[me].checks.includes(s));
  if (newChecks.length) allows.push('new checks next move (' + newChecks.slice(0, 2).join(', ') + ')');
  const newThreats = F1[op].enPrise.filter(t => !F0[op].enPrise.some(u => u.s === t.s));
  if (newThreats.length) allows.push('a threat against the ' + NAME[newThreats[0].type] + ' on ' + newThreats[0].s);
  let bestGain = null;
  for (const [s, n] of Object.entries(F1[me].pieceMob)) { const before = F0[me].pieceMob[s === m.to ? m.from : s] || 0; const p = load(fen).get(s === m.to ? m.from : s); if (p && p.type !== 'p' && p.type !== 'k' && s !== m.to && n - before >= 3 && (!bestGain || n - before > bestGain.d)) bestGain = { s, d: n - before, t: p.type }; }
  if (bestGain) allows.push('the ' + NAME[bestGain.t] + ' on ' + bestGain.s + ' to come alive (+' + bestGain.d + ' squares)');
  if (F1[me].rooksOpen.length + F1[me].rooksHalf.length > F0[me].rooksOpen.length + F0[me].rooksHalf.length) allows.push('a rook on an open line');
  if (F1[op].kingHits > F0[op].kingHits + 1) allows.push('a build-up against the king (' + F0[op].kingHits + '→' + F1[op].kingHits + ' attacks near it)');
  const lostChecks = F0[op].checks.filter(s => !F1[op].checks.includes(s));
  if (lostChecks.length) prevents.push('the opponent\'s ' + lostChecks.slice(0, 2).join(', '));
  const lostCaps = F0[op].captures.filter(s => !F1[op].captures.includes(s));
  if (lostCaps.length && !m.captured) prevents.push('captures like ' + lostCaps.slice(0, 2).join(', '));
  if (F0[op].mobility - F1[op].mobility >= 4) prevents.push('free play: the opponent drops from ' + F0[op].mobility + ' to ' + F1[op].mobility + ' legal moves');
  if (F0[me].enPrise.length > F1[me].enPrise.length) prevents.push('the threat to the ' + NAME[F0[me].enPrise[0].type] + ' on ' + F0[me].enPrise[0].s);
  if (weakCount(F2[me]) > weakCount(F0[me])) concedes.push('a pawn weakness (' + [...F2[me].pawns.isolated.filter(s => !F0[me].pawns.isolated.includes(s)).map(s => 'isolated ' + s), ...F2[me].pawns.doubled.filter(s => !F0[me].pawns.doubled.includes(s)).map(s => 'doubled ' + s), ...F2[me].pawns.backward.filter(s => !F0[me].pawns.backward.includes(s)).map(s => 'backward ' + s)].slice(0, 2).join(', ') + ')');
  if (m.captured && weakCount(F2[op]) > weakCount(F0[op])) allows.push('pressure on new weak pawns (after the recapture)');
  if (F1[me].kingDanger > F0[me].kingDanger + 6) concedes.push('some king safety');
  if (info.sac) concedes.push('material, for activity');
  const newHoles = F1[me].holes.filter(s => !F0[me].holes.includes(s));
  if (newHoles.length && m.piece === 'p') concedes.push('the ' + newHoles.slice(0, 2).join(' and ') + ' square' + (newHoles.length > 1 ? 's' : ''));
  if (m.piece === 'p' && !m.captured) concedes.push('flexibility (pawn moves can\'t be taken back)');
  return { allows, prevents, concedes };
}

/* ---------- personalities (Chess.com's 16) and their engine layers ---------- */
// Axes: A attacking(+)/positional(-), E emotional(+)/calm(-), I intuitive(+)/calculating(-), S studious(+)/playful(-).
// The 16 personalities are the 16 combinations of four poles, as in Chess.com's quiz (chesspersonality.com).
// Each row: the poles, Chess.com's pole scores (out of 5), its current exemplar ("player like you") with profile,
// and the type and player that held the same row in the original 2015 quiz. Rows, not names, are what match:
// e.g. the 2015 "Magician" (Tal) row is today's Caveman, and today's Magician row was the 2015 "Champion" (Kasparov).
// ax = [attacking, emotional, intuitive, studious], each = (left pole - right pole) / 5 from Chess.com's scores.
// players = whose games tune the layer: the current exemplar and the 2015 player, weighted equally.
const PERSONALITIES = [
  { id: 'anaconda', name: 'The Anaconda', poles: ['Intuitive', 'Positional', 'Calm', 'Playful'], ax: [-0.2, -0.2, 0.6, -0.6], gm: 'Magnus Carlsen', link: 'https://www.chess.com/member/magnuscarlsen', former: { type: 'Grinder', player: 'Anatoly Karpov' }, players: ['magnuscarlsen', 'Karpov'], openings: ['London System', 'Semi-Tarrasch Defense'], style: 'Positional', blurb: 'Plays for control: builds pressure slowly in the middlegame or grinds the endgame, and enjoys a clean, accurate win.' },
  { id: 'artist', name: 'The Artist', poles: ['Intuitive', 'Positional', 'Emotional', 'Studious'], ax: [-0.6, 0.6, 0.6, 0.2], gm: 'Judit Polgar', link: 'https://www.chess.com/member/queenjudit', former: { type: 'Genius', player: 'José Raúl Capablanca' }, players: ['Polgar', 'Capablanca'], openings: ['Trompowsky Attack', 'Budapest Gambit'], style: 'Intuitive', blurb: 'Finds the moves a position needs by feel rather than calculating to the end, loves beautiful patterns, and rides emotional highs and lows.' },
  { id: 'assassin', name: 'The Assassin', poles: ['Intuitive', 'Attacking', 'Calm', 'Studious'], ax: [0.2, -0.6, 0.6, 0.6], gm: 'Garry Kasparov', link: 'https://www.chess.com/member/garrykasparov', former: { type: 'Natural', player: 'Viswanathan Anand' }, players: ['Kasparov', 'Anand'], openings: ['Fantasy Variation', 'Sicilian Dragon'], style: 'Attacking', blurb: 'Hunts the king methodically and rarely lets go; unbothered by threats, and happy to wait for the opponent to slip.' },
  { id: 'caveman', name: 'The Caveman', poles: ['Intuitive', 'Attacking', 'Emotional', 'Playful'], ax: [0.6, 0.2, 0.6, -0.2], gm: 'Ian Nepomniachtchi', link: 'https://www.chess.com/member/lachesisq', former: { type: 'Magician', player: 'Mikhail Tal' }, players: ['lachesisq', 'Tal'], openings: ['Scotch Game', 'French Defense'], style: 'Attacking', blurb: 'Raw attacking power on strong instinct, without everything worked out; unstoppable on a high, shaky on tilt.' },
  { id: 'grappler', name: 'The Grappler', poles: ['Calculating', 'Positional', 'Emotional', 'Playful'], ax: [-0.2, 1.0, -0.6, -0.2], gm: 'Hikaru Nakamura', link: 'https://www.chess.com/member/hikaru', former: { type: 'Escape Artist', player: 'Viktor Korchnoi' }, players: ['hikaru', 'Korchnoi'], openings: ['Exchange Slav', 'Berlin Defense'], style: 'Positional', blurb: 'A positional fighter with showmanship: smothers the opponent\'s ideas until they give in; thrives on a streak, struggles to restart after setbacks.' },
  { id: 'inventor', name: 'The Inventor', poles: ['Calculating', 'Positional', 'Calm', 'Playful'], ax: [-0.6, -0.2, -0.2, -0.6], gm: 'Levy Rozman (GothamChess)', link: 'https://www.chess.com/member/gothamchess', former: { type: 'Surgeon', player: 'Emanuel Lasker' }, players: ['gothamchess', 'Lasker'], openings: ['Réti Opening', 'Philidor Defense'], style: 'Calculating', blurb: 'Combines good calculation with positional play to find fresh ideas in simple-looking positions; confident and even-tempered.' },
  { id: 'jester', name: 'The Jester', poles: ['Calculating', 'Attacking', 'Calm', 'Playful'], ax: [0.6, -0.2, -0.2, -1.0], gm: 'Anish Giri', link: 'https://www.chess.com/member/anishgiri', former: { type: 'Assassin', player: 'Bobby Fischer' }, players: ['anishgiri', 'Fischer'], openings: ['Evans Gambit', 'Stafford Gambit'], style: 'Tricky', blurb: 'Treats chess as a game, but is always thinking: sets tricks, traps and swindles, and has fun win or lose.' },
  { id: 'machine', name: 'The Machine', poles: ['Calculating', 'Attacking', 'Calm', 'Studious'], ax: [0.6, -0.2, -0.2, 0.6], gm: 'Gukesh D', link: 'https://www.chess.com/member/gukeshdommaraju', former: { type: 'Mastermind', player: 'Alexander Alekhine' }, players: ['gukeshdommaraju', 'Alekhine'], openings: ["Queen's Gambit", 'Caro-Kann Defense'], style: 'Calculating', blurb: 'Relentless, patient pressure: attacks without hurrying, guided by calculation, and looks for the best move every time.' },
  { id: 'madscientist', name: 'The Mad Scientist', poles: ['Calculating', 'Attacking', 'Emotional', 'Playful'], ax: [0.2, 0.6, -0.6, -1.0], gm: 'Anna Cramling', link: 'https://www.chess.com/member/annacramling', former: { type: 'Barbarian', player: 'Hikaru Nakamura' }, players: ['annacramling', 'Nakamura'], openings: ["Larsen's Opening", 'Modern Defense'], style: 'Dynamic', blurb: 'Always brewing something dangerous; sees attacking ideas others miss, and bounces back quickly from the mistakes emotion causes.' },
  { id: 'magician', name: 'The Magician', poles: ['Calculating', 'Attacking', 'Emotional', 'Studious'], ax: [0.2, 0.6, -0.6, 0.2], gm: 'Alireza Firouzja', link: 'https://www.chess.com/member/firouzja2003', former: { type: 'Champion', player: 'Garry Kasparov' }, players: ['firouzja2003', 'Kasparov'], openings: ['Italian Game', "King's Indian Defense"], style: 'Calculating', blurb: 'Sets the board on fire with calculated tactics and combinations; knowledgeable, but emotions can steer the critical moments.' },
  { id: 'mastermind', name: 'The Mastermind', poles: ['Calculating', 'Positional', 'Emotional', 'Studious'], ax: [-0.6, 0.2, -0.2, 0.2], gm: 'Fabiano Caruana', link: 'https://www.chess.com/member/fabianocaruana', former: { type: 'Mad Scientist', player: 'Wilhelm Steinitz' }, players: ['fabianocaruana', 'Steinitz'], openings: ['English Attack', 'Benoni Defense'], style: 'Calculating', blurb: 'Digs deep into every position to set snares a step ahead; methodical, yet can hold a grudge or tilt when fixated on winning.' },
  { id: 'professor', name: 'The Professor', poles: ['Intuitive', 'Positional', 'Calm', 'Studious'], ax: [-0.2, -0.6, 0.6, 0.6], gm: 'Viswanathan Anand', link: 'https://www.chess.com/member/anand', former: { type: 'Technician', player: 'Vladimir Kramnik' }, players: ['Anand', 'Kramnik'], openings: ['Ruy Lopez', 'Sicilian Najdorf'], style: 'Logical', blurb: 'Plays from deep chess culture, patterns and understanding; rarely emotional, and treats every loss as a lesson.' },
  { id: 'romantic', name: 'The Romantic', poles: ['Intuitive', 'Attacking', 'Emotional', 'Studious'], ax: [0.6, 0.6, 0.2, 1.0], gm: 'Paul Morphy', link: 'https://www.chess.com/players/paul-morphy', former: { type: 'Romantic', player: 'Vasyl Ivanchuk' }, players: ['Morphy', 'Ivanchuk'], openings: ["King's Gambit", 'Scandinavian Defense'], style: 'Dynamic', blurb: 'Wins with unexpected ideas more than by out-calculating; moody, so losses hurt, but brilliant when it is flowing.' },
  { id: 'swindler', name: 'The Swindler', poles: ['Intuitive', 'Attacking', 'Calm', 'Playful'], ax: [0.2, -0.2, 0.6, -0.6], gm: 'The Botez Sisters', link: 'https://www.chess.com/member/botezsisters', former: { type: 'Prodigy', player: 'Magnus Carlsen' }, players: ['alexandrabotez', 'Carlsen'], openings: ["King's Indian Attack", 'Benko Gambit'], style: 'Practical', blurb: 'Knows chess is a game of problems and keeps handing the opponent hard ones; loves turning a lost position into a draw or a win.' },
  { id: 'technician', name: 'The Technician', poles: ['Calculating', 'Positional', 'Calm', 'Studious'], ax: [-0.2, -0.6, -0.6, 0.2], gm: 'Ding Liren', link: 'https://www.chess.com/member/chefshouse', former: { type: 'Professional', player: 'Mikhail Botvinnik' }, players: ['chefshouse', 'Botvinnik'], openings: ['Four Knights Game', 'Slav Defense'], style: 'Technical', blurb: 'Gets the most from every position and rarely lets a win slip, through calculation and theory; very much in control of emotions.' },
  { id: 'wildcard', name: 'The Wildcard', poles: ['Intuitive', 'Positional', 'Emotional', 'Playful'], ax: [-0.6, 0.2, 0.2, -0.6], gm: 'Eric Hansen', link: 'https://www.chess.com/member/hansen', former: { type: 'Anaconda', player: 'Aron Nimzowitsch' }, players: ['hansen', 'Nimzowitsch'], openings: ['Nakhmanson Gambit', 'Albin Countergambit'], style: 'Intuitive', blurb: 'Can play any style depending on mood; studies little but senses the right move, and lets emotion swing between sacrificial and greedy.' }
];
// Chess.com's data gives the Machine a 4-1 playful score although its row is studious; Chess Lens uses the row (studious).
// Display names for the players whose games tune each layer (Chess.com usernames are online games; others are classical games).
const PLAYER_NAMES = { magnuscarlsen: 'Magnus Carlsen', lachesisq: 'Ian Nepomniachtchi', hikaru: 'Hikaru Nakamura', gothamchess: 'Levy Rozman', anishgiri: 'Anish Giri', gukeshdommaraju: 'Gukesh D', annacramling: 'Anna Cramling', firouzja2003: 'Alireza Firouzja', fabianocaruana: 'Fabiano Caruana', alexandrabotez: 'Alexandra Botez', chefshouse: 'Ding Liren', hansen: 'Eric Hansen', Karpov: 'Anatoly Karpov', Polgar: 'Judit Polgar', Capablanca: 'José Raúl Capablanca', Kasparov: 'Garry Kasparov', Anand: 'Viswanathan Anand', Tal: 'Mikhail Tal', Korchnoi: 'Viktor Korchnoi', Lasker: 'Emanuel Lasker', Fischer: 'Bobby Fischer', Alekhine: 'Alexander Alekhine', Nakamura: 'Hikaru Nakamura', Steinitz: 'Wilhelm Steinitz', Kramnik: 'Vladimir Kramnik', Morphy: 'Paul Morphy', Ivanchuk: 'Vasyl Ivanchuk', Carlsen: 'Magnus Carlsen', Botvinnik: 'Mikhail Botvinnik', Nimzowitsch: 'Aron Nimzowitsch' };
const isOnline = key => /^[a-z0-9]+$/.test(key);
const playerName = key => PLAYER_NAMES[key] || key;
function priorWeights(ax) {
  const [A, E, I, S] = ax;
  return { attack: 0.5 + 0.6 * A, initiative: 0.5 + 0.5 * A + 0.2 * E - 0.2 * I * 0, risk: 0.2 + 0.5 * E + 0.3 * A - 0.3 * S, prophylaxis: 0.4 - 0.5 * A + 0.3 * S, structure: 0.3 + 0.4 * S - 0.2 * A, space: 0.3 + 0.2 * A, activity: 0.4 + 0.2 * S + 0.2 * I, simplify: 0.1 - 0.4 * E - 0.3 * A, safety: 0.3 - 0.5 * E + 0.2 * S, tension: 0.2 + 0.4 * E - 0.3 * S };
}
function priorTol(ax) { const [A, E, , S] = ax; return Math.max(1.2, Math.min(4.5, 2 + 0.8 * (E + 1) + 0.5 * (A + 1) - 0.8 * (S + 1))); }
/* weights fitted from each grandmaster's real choices are merged in from layers.json when available */
let FITTED = {}, SCALE = null, AVG = null;
let SACREF = null;
function setFitted(obj) { MEANS = null; FITTED = (obj && obj.fitted) || {}; SCALE = (obj && obj.scale) || null; AVG = (obj && obj.avg) || null; SACREF = (obj && obj.sacRef) || null; }
function sacRef() { return SACREF; }
function normTo(w, n) { const L = Math.sqrt(DIMS.reduce((a, d) => a + (w[d] || 0) ** 2, 0)) || 1; return Object.fromEntries(DIMS.map(d => [d, (w[d] || 0) / L * n])); }
// layer = personality profile (60%) + what masters in general prefer among equal moves (25%) + this master's own deviations
// BLEND_P: how much the row's prior (from its four axes) counts against its two players' fitted choices, using only
// what is distinctive about the row (CENTER below). Measured held out (tools/fitrows.js TUNE, 5 folds): how often each
// coach, run as the app runs it, picks its players' move among the near-equal ones, and on the 62 test positions how
// often two coaches pick the same move. The uncentered prior at 0.6: 45.8%, 77% alike. Centered at 0.6 (used): 46.6%,
// 58% alike. No prior: 48.4%, 61% alike, but rows lose their identity (the Caveman's top value becomes safety). The
// centered prior keeps each row's own lean for about 2 points of fidelity.
let BLEND_P = 0.6;
// CENTER: use only what is distinctive about the row's prior (the prior minus its mean over the 16 rows); the shared part
// of the prior is the same for every coach, so it only makes the coaches alike
let CENTER = 1, PRIOR_MEAN = null;
function priorMean() {
  if (PRIOR_MEAN) return PRIOR_MEAN;
  const ps = PERSONALITIES.map(p => normTo(priorWeights(p.ax), 1.6));
  return (PRIOR_MEAN = Object.fromEntries(DIMS.map(d => [d, ps.reduce((a, v) => a + v[d], 0) / ps.length])));
}
function blend(prior, fit) {
  const p0 = normTo(prior, 1.6), m = CENTER ? priorMean() : null, p = m ? Object.fromEntries(DIMS.map(d => [d, p0[d] - m[d]])) : p0, a = AVG ? normTo(AVG, 1.6) : null;
  return Object.fromEntries(DIMS.map(d => [d, BLEND_P * p[d] + (a ? 0.25 * a[d] : 0) + (fit && AVG ? 0.6 * (fit.w[d] - AVG[d]) : 0)]));
}
// Match a profile to a row: your side of each axis picks the row (as in Chess.com's quiz). ax = [attacking, emotional,
// intuitive, studious], each -1..1. score = how strongly you sit on that row's side of each axis (max 4);
// sim (50-100%) says how clear-cut the match is; the next rows are the ones that flip your least certain axis.
function rankRows(ax) {
  return PERSONALITIES.map(p => {
    const score = p.ax.reduce((s, x, i) => s + Math.sign(x) * (ax[i] || 0), 0);
    return { p, score, sim: Math.round(50 + 50 * score / 4) };
  }).sort((a, b) => b.score - a.score);
}
// Every layer has the same structure: its weights, plus a sharp-position and a quiet-position variant,
// each fitted on its two players' own choices (layers.json "fitted", keyed by layer id).
// Spread: every coach's weights share a large common part (the average of all players, and what the four axes have in
// common), and that part makes coaches pick the same moves. Each weight vector is pushed away from the mean of all 16
// coaches (of the same mode) by SPREAD times its own difference from it, then scaled back to its own size: what is
// distinctive about a coach counts for more, what every coach shares for less. Tuned in tools (HOW-STYLE-WORKS.md).
let SPREAD = 0.4, MEANS = null;
// FITTED_LOSS: how much each coach gives up for style. 0: a fixed 0.35 for every coach. 1: the rate its own players
// traded win-% points for style (the fit's loss weight, layers.json lossW): masters treat soundness as nearly everything,
// so the style becomes a tie-break and the coaches stop differing. 2 (used): 0.35 on average, scaled per coach by how much
// its players traded compared with the other rows' players (Grappler, Swindler, Mad Scientist the most, Assassin the least).
let FITTED_LOSS = 2;
function setSpread(k, p, fl, c) { SPREAD = k; if (p != null) BLEND_P = p; if (fl != null) FITTED_LOSS = fl; if (c != null) CENTER = c; MEANS = null; }
function getSpread() { return [SPREAD, BLEND_P, FITTED_LOSS, CENTER]; }
// the loss weight for weights w: the fitted rate (for weights of size 1.6) scaled to w's size, or the fixed 0.35
function lossWFor(f, w, main) {
  if (!FITTED_LOSS || !f || f.lossW == null) return 0.35;
  if (FITTED_LOSS === 2) {
    const all = PERSONALITIES.map(p => FITTED[p.id] && FITTED[p.id].lossW).filter(x => x != null), mean = all.reduce((a, b) => a + b, 0) / (all.length || 1);
    return +(0.35 * (main || f).lossW / mean).toFixed(3);
  }
  const n = Math.sqrt(DIMS.reduce((a, d) => a + (w[d] || 0) ** 2, 0)); return f.lossW * n / 1.6;
}
function meansOf() {
  if (MEANS) return MEANS;
  const acc = {};
  for (const p of PERSONALITIES) {
    const prior = priorWeights(p.ax), fit = FITTED[p.id];
    const add = (key, w) => { const a = acc[key] = acc[key] || { n: 0, w: Object.fromEntries(DIMS.map(d => [d, 0])) }; a.n++; for (const d of DIMS) a.w[d] += w[d]; };
    add('main', blend(prior, fit));
    for (const m of ['sharp', 'quiet']) if (fit && fit[m]) add(m, blend(prior, fit[m]));
  }
  MEANS = Object.fromEntries(Object.entries(acc).map(([k, a]) => [k, Object.fromEntries(DIMS.map(d => [d, a.w[d] / a.n]))]));
  return MEANS;
}
function spread(w, key) {
  const M = SPREAD ? meansOf() : null, m = M && (M[key] || M.main); if (!m) return w;
  const size = v => Math.sqrt(DIMS.reduce((a, d) => a + v[d] * v[d], 0)) || 1;
  const out = Object.fromEntries(DIMS.map(d => [d, w[d] + SPREAD * (w[d] - m[d])])), f = size(w) / size(out);
  return Object.fromEntries(DIMS.map(d => [d, out[d] * f]));
}
function layerFor(id) {
  const p = PERSONALITIES.find(x => x.id === id) || PERSONALITIES[0];
  const prior = priorWeights(p.ax), tol = priorTol(p.ax);
  const fit = FITTED[p.id];
  const layer = { id: p.id, name: p.name, gm: p.gm, personality: p, w: spread(blend(prior, fit), 'main'), tol, modes: null,
    fit: fit ? { from: p.players.map(playerName).join(' and '), players: p.players.map(k => ({ key: k, name: playerName(k), online: isOnline(k), n: fit.players && fit.players[k] ? fit.players[k].n : 0 })), n: fit.n, styleHit: fit.styleHit, chance: fit.chance } : null };
  // sharp / quiet variants where the two players gave enough positions of that kind (80+)
  layer.lossW = lossWFor(fit, layer.w);
  if (fit && (fit.sharp || fit.quiet)) {
    layer.modes = {};
    if (fit.sharp) { const w = spread(blend(prior, fit.sharp), 'sharp'); layer.modes.sharp = { label: 'sharp positions', w, tol: Math.min(4.5, tol + 1), lossW: lossWFor(fit.sharp, w, fit) }; }
    if (fit.quiet) { const w = spread(blend(prior, fit.quiet), 'quiet'); layer.modes.quiet = { label: 'quiet positions', w, tol: Math.max(1.2, tol - 0.5), lossW: lossWFor(fit.quiet, w, fit) }; }
  }
  return layer;
}
function zIntent(x) {
  const out = {};
  for (const d of DIMS) out[d] = SCALE && SCALE[d] ? (x[d] - SCALE[d][0]) / (SCALE[d][1] || 1) : x[d];
  return out;
}
// a coach's weights shifted for one game (o.tilt: dimension -> amount added), e.g. the Wildcard's mood that game
function tilted(w, tilt) { return tilt ? Object.fromEntries(DIMS.map(d => [d, (w[d] || 0) + (tilt[d] || 0)])) : w; }
function layerPick(fen, lines, layerId, o) {
  if (!lines || !lines.length) return null;
  const layer = layerFor(layerId);
  const best = lines[0], wBest = lineWP(best);
  let w = layer.w, tol = layer.tol, modeLabel = layer.name;
  const char = C.positionCharacter(fen, lines);
  let lw = layer.lossW;
  if (layer.modes && layer.modes[char]) { w = layer.modes[char].w; tol = layer.modes[char].tol; lw = layer.modes[char].lossW; modeLabel = layer.name + ', ' + layer.modes[char].label; }
  w = tilted(w, o && o.tilt);
  if (best.mate != null && best.mate > 0) return { uci: best.pv[0], layer, mode: modeLabel, objective: true, reason: 'A forced mate: no style overrides that.', why: [] };
  const F0 = features(fen);
  const cands = lines.filter(l => l.pv && l.pv[0] && wBest - lineWP(l) <= tol && !(wBest >= 50 && lineWP(l) < 50));
  let top = null;
  for (const l of cands) {
    const it = intents(fen, l.pv[0], F0); if (!it) continue;
    const z = zIntent(it.x);
    let score = 0; for (const d of DIMS) score += (w[d] || 0) * z[d];
    score -= (wBest - lineWP(l)) * lw;
    if (!top || score > top.score) top = { l, z, score, it };
  }
  if (!top) return { uci: best.pv[0], layer, mode: modeLabel, objective: true, reason: '', why: [] };
  const contrib = DIMS.map(d => [d, (w[d] || 0) * top.z[d]]).filter(([, v]) => v > 0.15).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([d]) => d);
  const reason = contrib.length ? 'Fits ' + layer.name.replace('The ', 'the ') + '\'s priorities: ' + contrib.map(d => DIM_LABEL[d].toLowerCase()).join(' and ') + '.' : 'The most purposeful of the near-equal moves.';
  return { uci: top.l.pv[0], layer, mode: modeLabel, objective: top.l.pv[0] === best.pv[0], lossVsBest: wBest - lineWP(top.l), reason, why: contrib };
}

/* ---------- the coach's own moves when you play it ---------- */
// Its layer's decision (as layerPick: the same weights, the sharp/quiet variants, a tolerance for "about as good"),
// seen through a strength setting. Below master level a player does not see everything: the engine lines given here
// come from a shallow search ("sight"), the tolerance for near-equal moves is wider, the choice is less certain (a
// temperature), and now and then a move is simply worse than intended (a slip). Shared with tools/coachcalib.js,
// which measured the table against target accuracy per rating (HOW-STYLE-WORKS.md).
// columns: rating, sight depth, engine lines, extra tolerance (win %), weight on loss, temperature, slip chance
const STRENGTH = [
  [600, 1, 8, 14, 0.10, 1.00, 0.12],
  [850, 2, 8, 10, 0.13, 0.85, 0.08],
  [1200, 3, 7, 7, 0.18, 0.65, 0.05],
  [1600, 5, 6, 4, 0.25, 0.45, 0.025],
  [2000, 8, 5, 2, 0.32, 0.32, 0.01],
  [2400, 11, 5, 0.5, 0.35, 0.22, 0.003],
  [2800, 14, 4, 0, 0.45, 0.12, 0]];
function strengthAt(elo) {
  const e = Math.max(STRENGTH[0][0], Math.min(STRENGTH[STRENGTH.length - 1][0], elo || 1200));
  let i = 0; while (i < STRENGTH.length - 2 && e > STRENGTH[i + 1][0]) i++;
  const a = STRENGTH[i], b = STRENGTH[i + 1], t = (e - a[0]) / (b[0] - a[0]), m = k => a[k] + (b[k] - a[k]) * t;
  return { elo: e, depth: Math.round(m(1)), lines: Math.round(m(2)), tol: m(3), k: m(4), tau: m(5), slip: m(6) };
}
// every candidate with the chance this coach plays it
function coachPickProbs(fen, lines, layerId, elo) {
  lines = (lines || []).filter(l => l && l.pv && l.pv[0]); if (!lines.length) return [];
  const S = strengthAt(elo), layer = layerFor(layerId);
  let w = layer.w, tol = layer.tol;
  const char = C.positionCharacter(fen, lines);
  if (layer.modes && layer.modes[char]) { w = layer.modes[char].w; tol = layer.modes[char].tol; }
  const best = lines[0], wBest = lineWP(best);
  if (best.mate != null && best.mate > 0 && S.elo >= 1000) return [{ u: best.pv[0], p: 1, loss: 0, why: 'mate' }];
  const F0 = features(fen), opts = [];
  for (const l of lines) {
    if (opts.some(o => o.u === l.pv[0])) continue;
    const wp = lineWP(l), loss = Math.max(0, wBest - wp); let style = 0;
    const it = F0 ? intents(fen, l.pv[0], F0) : null;
    if (it) { const z = zIntent(it.x); for (const d of DIMS) style += (w[d] || 0) * z[d]; }
    // "about as good" as it sees it; stronger players also never throw a won position away for style
    const ok = loss <= tol + S.tol && (S.tol >= 6 || !(wBest >= 50 && wp < 50));
    opts.push({ u: l.pv[0], loss, style, ok, score: style - S.k * loss });
  }
  const pool = opts.filter(o => o.ok).length ? opts.filter(o => o.ok) : [opts[0]], bad = opts.filter(o => !pool.includes(o));
  const mx = Math.max(...pool.map(o => o.score)), ws = pool.map(o => Math.exp((o.score - mx) / S.tau)), tot = ws.reduce((a, b) => a + b, 0);
  const slip = bad.length ? S.slip : 0;
  opts.forEach(o => { o.p = 0; });
  pool.forEach((o, i) => { o.p = (1 - slip) * ws[i] / tot; o.why = 'style'; });
  bad.forEach(o => { o.p = slip / bad.length; o.why = 'slip'; });
  return opts;
}
function coachPick(fen, lines, layerId, elo, rnd) {
  const ps = coachPickProbs(fen, lines, layerId, elo); if (!ps.length) return null;
  let r = (rnd || Math.random)(); for (const o of ps) { r -= o.p; if (r <= 0) return o; }
  return ps[0];
}

/* ---------- how a coach plays at a given strength, in its own style ----------
   Two separate questions for every move:
   1. How good is it? That is the strength. The coach looks only as far as a player of that rating tends to
      (humanLevel depth: the moves it can't see are the tactics it misses), and lets slip as much as such a player
      does: a draw among the moves it sees, weighted by how much each one gives away in its own view (T, in
      winning-chance points). Calibrated by self-play against typical Chess.com accuracy for each rating.
   2. Which move of that quality? That is the style, decided as on the Style tab (layerPick): among the moves of
      about the drawn quality, the one its layer values most (its sharp/quiet variant where it has one). A good move
      is chosen from all the near-best moves; a mistake from the mistakes of about the same size, so a coach's
      mistakes are in character too (an attacker over-presses, a positional player drifts). */
// [rating, how deep it looks, how much it lets slip (T), how many moves it considers]
const HUMAN_LEVELS = [[400, 1, 20, 24], [850, 1, 13, 20], [1200, 2, 10, 16], [1600, 3, 6, 12], [2000, 5, 3.5, 10], [2400, 8, 1.8, 8], [2800, 12, 0.8, 6]];
function humanLevel(elo) {
  const e = Math.max(400, Math.min(2800, elo || 1200)), P = HUMAN_LEVELS;
  let k = 0; while (k < P.length - 2 && e > P[k + 1][0]) k++;
  const [e0, d0, t0, n0] = P[k], [e1, d1, t1, n1] = P[k + 1], f = (e - e0) / (e1 - e0);
  return { depth: Math.max(1, Math.round(d0 + (d1 - d0) * f)), T: t0 + (t1 - t0) * f, mateSure: e >= 1000, lines: Math.round(n0 + (n1 - n0) * f) };
}
function humanMove(fen, lines, o) {
  const lv = humanLevel(o.elo), rnd = o.rand || Math.random;
  const best = lines && lines[0]; if (!best || !best.pv || !best.pv[0]) return null;
  if (best.mate != null && best.mate > 0 && lv.mateSure) return { uci: best.pv[0], loss: 0, mate: true };
  const wBest = lineWP(best), cands = [];
  for (const l of lines) { if (!l.pv || !l.pv[0] || cands.some(c => c.u === l.pv[0])) continue; cands.push({ u: l.pv[0], l, loss: Math.max(0, wBest - lineWP(l)) }); }
  const pick = (arr, f) => { const v = arr.map(f), mx = Math.max(...v), ws = v.map(x => Math.exp(x - mx)); let r = rnd() * ws.reduce((a, b) => a + b, 0); for (let i = 0; i < arr.length; i++) { r -= ws[i]; if (r <= 0) return arr[i]; } return arr[arr.length - 1]; };
  const s = pick(cands, c => -c.loss / lv.T);                       // 1. how good
  if (!o.layerId) return { uci: s.u, loss: s.loss };
  const layer = layerFor(o.layerId); let w = layer.w, tol = layer.tol;  // 2. which one, by style
  let lw = layer.lossW;
  const char = C.positionCharacter(fen, lines); if (layer.modes && layer.modes[char]) { w = layer.modes[char].w; tol = layer.modes[char].tol; lw = layer.modes[char].lossW; }
  w = tilted(w, o.tilt);
  const good = s.loss <= tol, F0 = (o.cache && o.cache.__F0) || features(fen); if (o.cache) o.cache.__F0 = F0;
  const pool = cands.filter(c => good ? c.loss <= tol && !(wBest >= 50 && lineWP(c.l) < 50) : c.loss >= s.loss * 0.5 && c.loss <= s.loss * 1.5 + 2);
  const zOf = u => { const k = o.cache && o.cache[u]; if (k !== undefined) return k; const it = intents(fen, u, F0), z = it ? zIntent(it.x) : null; if (o.cache) o.cache[u] = z; return z; };
  for (const c of pool) { let sc = 0; const z = zOf(c.u); if (z) for (const d of DIMS) sc += (w[d] || 0) * z[d]; c.style = sc - lw * c.loss; }
  const ch = pool.length ? pick(pool, c => c.style / 0.25) : s;
  return { uci: ch.u, loss: ch.loss, styled: ch !== s, good };
}

/* ---------- the chess personality test ---------- */
/* answers: [{fen, uci, cands:[{u, wp}], secs}] -> profile */
function scoreTest(answers) {
  const acc = Object.fromEntries(DIMS.map(d => [d, 0])); let n = 0; const times = []; const per = []; let nearBest = 0;
  for (const a of answers) {
    const F0 = features(a.fen);
    const all = [];
    for (const c of a.cands) { const it = intents(a.fen, c.u, F0); if (it) all.push({ u: c.u, z: zIntent(it.x) }); }
    let mine = all.find(c => c.u === a.uci);
    if (!mine) { const it = intents(a.fen, a.uci, F0); if (!it) continue; mine = { u: a.uci, z: zIntent(it.x) }; }
    const avg = Object.fromEntries(DIMS.map(d => [d, mean(all.map(c => c.z[d])) || 0]));
    const rel = Object.fromEntries(DIMS.map(d => [d, Math.max(-2.5, Math.min(2.5, mine.z[d] - avg[d]))]));
    for (const d of DIMS) acc[d] += rel[d];
    n++; if (a.secs) times.push(a.secs);
    if (a.cands.some(c => c.u === a.uci)) nearBest++;
    per.push({ rel, uci: a.uci });
  }
  if (!n) return null;
  const v = Object.fromEntries(DIMS.map(d => [d, acc[d] / n]));
  const medT = times.length ? times.slice().sort((x, y) => x - y)[Math.floor(times.length / 2)] : 30;
  const clamp = x => Math.max(-1, Math.min(1, x));
  const A = clamp(0.9 * (v.attack + v.initiative + 0.5 * v.risk - v.prophylaxis - 0.5 * v.structure - 0.5 * v.safety) / 2);
  const E = clamp(0.9 * (v.risk + 0.5 * v.initiative + 0.5 * v.tension - v.safety - v.simplify - 0.3 * v.structure) / 2);
  // intuitive: quick decisions, and choosing the move that keeps tension and hands the opponent problems over the safe one
  const I = clamp(0.45 * Math.log(35 / Math.max(3, medT)) + 0.4 * (v.tension + v.initiative + 0.5 * v.risk - v.safety - v.simplify) / 2);
  const S = clamp(0.8 * (v.structure + 0.5 * v.prophylaxis + 0.5 * v.safety - v.tension - 0.6 * v.risk) / 2 + 0.3 * (nearBest / n - 0.75));
  const me = [A, E, I, S];
  const ranked = rankRows(me);
  const styles = {
    Attacking: (v.attack + v.initiative) / 2, Positional: (v.prophylaxis + v.structure - 0.5 * v.attack) / 2, Technical: (v.simplify + v.safety) / 2, Calculating: (v.initiative + Math.log(Math.max(3, medT) / 35)) / 2,
    Tricky: (v.tension + 0.5 * v.risk) / 1.5, Dynamic: (v.risk + v.activity + 0.5 * v.initiative) / 2.5, Practical: (v.safety + 0.5 * v.simplify + 0.5 * Math.log(35 / Math.max(3, medT))) / 2,
    Intuitive: (v.activity + Math.log(35 / Math.max(3, medT))) / 2, Logical: (v.structure + 0.5 * v.prophylaxis + (nearBest / n - 0.75)) / 2
  };
  const styleRank = Object.entries(styles).map(([k, s]) => ({ style: k, score: Math.round(Math.max(3, Math.min(97, 50 + 30 * s))) })).sort((a, b) => b.score - a.score);
  const values = DIMS.map(d => [d, v[d]]).sort((a, b) => b[1] - a[1]);
  return { axes: { attacking: me[0], emotional: me[1], intuitive: me[2], studious: me[3] }, ranked, top: ranked[0], styleRank, values, n, nearBest, medT, per };
}
function valueSentence(rel) {
  const top = DIMS.map(d => [d, rel[d]]).sort((a, b) => b[1] - a[1]);
  const hi = top.filter(([, v]) => v > 0.35).slice(0, 2).map(([d]) => DIM_LABEL[d].toLowerCase());
  const lo = top.filter(([, v]) => v < -0.35).slice(-2).map(([d]) => DIM_LABEL[d].toLowerCase());
  let s = hi.length ? 'Compared with the other good moves, yours puts more weight on ' + hi.join(' and ') : 'Your move sits in the middle of the good options';
  if (lo.length) s += ', and less on ' + lo.join(' and ');
  return s + '.';
}

/* ---------- why you make mistakes: behavioural patterns ---------- */
function mistakeCauses(games) {
  // games: [{meta, recs, evals}] ; computes per-move situational flags for you and for peers
  const S = { you: [], peers: [] };
  const gameLevel = [];
  const sorted = games.slice().sort((a, b) => a.meta.endTime - b.meta.endTime);
  let prev = null;
  for (const g of sorted) {
    const me = g.meta.userColor;
    const ownMedian = { w: med(g.recs.filter(r => r.side === 'w').map(r => r.spent).filter(x => x != null)), b: med(g.recs.filter(r => r.side === 'b').map(r => r.spent).filter(x => x != null)) };
    const lastErr = { w: -99, b: -99 };
    for (let k = 0; k < g.recs.length; k++) {
      const r = g.recs[k]; if (r.cls === 'Forced' || r.cls === 'Book') continue;
      const who = r.side === me ? 'you' : 'peers';
      const pr = g.recs[k - 1];
      const m = ownMedian[r.side];
      const f = {
        err: r.loss >= 10, crit: r.gap >= 12,
        lowClock: r.clock != null && g.meta.base ? r.clock <= Math.max(10, Math.min(60, 0.1 * g.meta.base + 2 * (g.meta.inc || 0))) : null,
        fast: r.spent != null && m ? r.spent < 0.5 * m : null, slow: r.spent != null && m ? r.spent > 2.5 * m : null,
        afterCapture: !!(pr && pr.captured), afterOwnError: (r.i - lastErr[r.side]) <= 6, afterOppBlunder: !!(pr && pr.loss >= 15),
        winning: r.wpBefore >= 75, losing: r.wpBefore <= 25, level: r.wpBefore > 25 && r.wpBefore < 75,
        capture: !!r.captured, check: r.check, queen: r.piece === 'q', king: r.piece === 'k', late: r.fullmove > 40,
        threatIgnored: !!r.threatIgnored, hope: !!r.hope, refBackward: !!r.refBackward, refKnight: r.refPiece === 'n', refQuiet: !!r.refQuiet, missedForcing: !!r.missedForcing
      };
      if (f.err) lastErr[r.side] = r.i;
      S[who].push(f);
    }
    // game level (you)
    const acc = C.gameAcc(g.recs.filter(r => r.side === me && r.cls !== 'Forced' && r.cls !== 'Book').map(r => r.acc));
    const local = new Date(g.meta.endTime); const h = local.getHours();
    const gap = prev ? (g.meta.endTime - prev.meta.endTime) / 60000 : 1e9;
    const sessionIdx = prev && gap < 45 ? (prev._sess || 1) + 1 : 1; g._sess = sessionIdx;
    gameLevel.push({ acc, late: h >= 23 || h < 5, afterLoss: !!(prev && prev.meta.result === 'loss' && gap < 60), longSession: sessionIdx >= 4, daily: g.meta.timeClass === 'daily' });
    prev = g;
  }
  const rate = (arr, pred) => { const s = arr.filter(pred); return { n: s.length, err: s.filter(f => f.err).length, r: s.length ? s.filter(f => f.err).length / s.length : null }; };
  const out = [];
  const tri = (key, title, pred, base, why, fix) => {
    const yw = rate(S.you, pred), yo = rate(S.you, base), pw = rate(S.peers, pred), po = rate(S.peers, base);
    if (yw.n < 8 || yo.n < 8 || yw.r == null || yo.r == null) return;
    const rry = (yw.r + 0.01) / (yo.r + 0.01), rrp = pw.r != null && po.r != null && pw.n >= 8 ? (pw.r + 0.01) / (po.r + 0.01) : 1;
    const score = (Math.log(rry) - 0.6 * Math.log(rrp)) * Math.sqrt(Math.min(yw.err, 40)) * 0.6;
    out.push({ key, title, score, why, fix, ev: 'Your mistake rate is ' + pct(yw.r) + ' here vs ' + pct(yo.r) + ' otherwise (' + yw.err + ' of ' + yw.n + ' moves). Peers: ' + pct(pw.r) + ' vs ' + pct(po.r) + '.', share: yw.err });
  };
  const all = f => true, not = k => f => !f[k];
  tri('lowClock', 'You lose the thread when your clock gets low', f => f.lowClock === true, f => f.lowClock === false, 'Under time pressure you switch from checking to hoping. The deeper cause is usually earlier: time spent on moves that didn\'t need it.', 'Bank time in the opening and in quiet positions. When under a minute, play safe, solid moves and premove only recaptures you are sure of.');
  tri('fastCrit', 'You don\'t slow down when the position turns critical', f => f.fast === true && f.crit, f => f.fast === false && f.crit, 'In positions where only one move works, your quick moves go wrong far more often. You play these moments at the same pace as routine ones, so the danger signals get missed.', 'Learn the triggers that mean "stop": a check, a capture, a piece en prise, an open line to a king. When one appears, take 3× your usual time.');
  tri('slow', 'Long thinks end in the wrong move', f => f.slow === true, f => f.slow === false, 'After a long think you often still pick a mistake. That usually means calculating the same line over and over instead of comparing candidates, and then choosing under the stress of the lost time.', 'In long thinks, list 2–3 candidate moves first, check each one\'s forcing replies, then decide. If you are going round in circles, pick the safest candidate.');
  tri('afterCapture', 'You recapture on autopilot', f => f.afterCapture, f => !f.afterCapture, 'Right after your opponent captures, your error rate jumps. The "obvious" recapture gets played without checking for an in-between move, or a better way to recapture.', 'Before every recapture, ask: is there a check, a capture or a threat first? Which piece should recapture?');
  tri('afterOwnError', 'One mistake leads to another', f => f.afterOwnError, f => !f.afterOwnError, 'After a mistake, the next few moves are much more error-prone for you than for your peers. That is in-game tilt: frustration or hurrying to fix things.', 'After a mistake, take one slow breath-move: reassess the position from scratch as if it were a new game.');
  tri('afterOppBlunder', 'Opponent blunders throw you off', f => f.afterOppBlunder, f => !f.afterOppBlunder, 'When your opponent blunders, you often fail to punish it, or err straight back. Excitement makes you grab the first good-looking move instead of the best one.', 'When the opponent errs, slow down: look for the most forcing way to punish it (checks, captures, threats) before moving.');
  tri('winning', 'You relax when you are winning', f => f.winning, f => f.level, 'Your error rate climbs in clearly winning positions. Complacency: you stop checking the opponent\'s counterplay because the game "feels won".', 'When winning, switch to safety mode: what is their most annoying check, capture or threat? Trade pieces and remove counterplay.');
  tri('losing', 'You panic when you are worse', f => f.losing, f => f.level, 'In bad positions your moves get much worse, not just the position. Desperation leads to unsound tries instead of making the opponent work.', 'When worse, aim for the most stubborn defence and set practical problems, not wild gambles.');
  tri('capture', 'Material grabs backfire', f => f.capture, f => !f.capture, 'Your captures are mistakes more often than your other moves. Greed: taking material without checking what the capture allows.', 'Before capturing, ask: why is this free? What does my piece leave behind, and what can they do after I take?');
  tri('check', 'Checks that don\'t help', f => f.check, f => !f.check, 'Your checks go wrong more often than your other moves. Reflex checks drive the king to a better square or waste time.', 'Only check with a purpose: does it win material, mate, or improve my position? Otherwise keep the check in reserve.');
  tri('queen', 'Queen adventures', f => f.queen, f => !f.queen, 'Your queen moves are your least accurate. Usually: the queen goes hunting alone and gets chased, or abandons defence.', 'Move the queen last: bring the other pieces first, and keep it near the action but out of reach of tempo-gaining attacks.');
  tri('late', 'Long games wear you down', f => f.late, f => !f.late, 'After move 40, your error rate rises well above your peers\'. That points to fatigue or a lack of endgame technique.', 'Study a few endgame techniques until they are automatic, so long games need less fresh calculation.');
  // error mechanics: share of your errors vs peers' errors
  const yErr = S.you.filter(f => f.err), pErr = S.peers.filter(f => f.err);
  const mech = (key, title, pred, why, fix) => {
    if (yErr.length < 6) return;
    const ys = yErr.filter(pred).length / yErr.length, ps = pErr.length ? pErr.filter(pred).length / pErr.length : null;
    const score = (ys - (ps == null ? 0.15 : ps)) * Math.sqrt(yErr.length) * 1.8;
    if (ys > 0.08) out.push({ key, title, score, why, fix, ev: pct(ys) + ' of your mistakes fit this pattern (peers: ' + pct(ps) + ').', share: Math.round(ys * yErr.length) });
  };
  mech('threatIgnored', 'You don\'t ask what the opponent\'s last move threatens', f => f.threatIgnored, 'Many of your mistakes leave a piece that was already attacked. You are following your own plan and not checking what changed after the opponent moved.', 'Make "what does their move attack?" the first question every single move, before your own ideas.');
  mech('hope', 'Hope chess: threats without checking the reply', f => f.hope, 'Your mistakes are often attacking moves that create a threat and then get refuted. You see your idea, but not their best answer.', 'For every attacking move, find the opponent\'s best reply before playing it, especially checks and captures.');
  mech('refBackward', 'Backward moves are your blind spot', f => f.refBackward, 'The move that punished you was often a retreat or a backward capture. Human attention scans forward; backward moves get missed.', 'When checking the opponent\'s replies, include long backward diagonals and retreats.');
  mech('refKnight', 'Knight tactics sneak up on you', f => f.refKnight, 'A big share of the punishments came from knight moves: forks and jumps that are harder to visualise than straight lines.', 'Drill knight forks: for each enemy knight, picture every square it can reach in one and two moves.');
  mech('refQuiet', 'You miss quiet killer moves', f => f.refQuiet, 'The refutation was often a quiet move (no check or capture), which slips past a "checks and captures" scan.', 'After checks and captures, also scan for quiet moves that attack two things or cut off your king.');
  mech('missedForcing', 'Principled moves over forcing ones', f => f.missedForcing, 'You often played a sensible-looking quiet move while a forcing win (check or capture) was there. You play on principle before checking for tactics.', 'Before any quiet move, run a 10-second check: every check and capture for both sides.');
  // between games
  const gl = gameLevel.filter(x => x.acc != null);
  const grp = (pred) => { const a = gl.filter(pred).map(x => x.acc); return { n: a.length, m: mean(a) }; };
  const gtri = (key, title, pred, why, fix) => {
    const w = grp(pred), o = grp(x => !pred(x));
    if (w.n < 4 || o.n < 4) return;
    const d = o.m - w.m; const score = d / 3 * Math.sqrt(Math.min(w.n, 20)) * 0.6;
    if (d > 1.5) out.push({ key, title, score, why, fix, ev: 'Accuracy ' + w.m.toFixed(1) + ' in these games vs ' + o.m.toFixed(1) + ' otherwise (' + w.n + ' games).', share: w.n });
  };
  gtri('afterLoss', 'Tilt carries into the next game', x => x.afterLoss && !x.daily, 'Games started within an hour of a loss are clearly less accurate. The previous game is still on your mind.', 'After a loss, take a 10-minute break or review the loss before queuing again.');
  gtri('late', 'Late-night games are your weakest', x => x.late && !x.daily, 'Games finishing between 11pm and 5am are clearly less accurate. Tiredness hits calculation first.', 'Keep serious rated games for when you are fresh; play puzzles or unrated games late at night.');
  gtri('longSession', 'Long sessions drag your level down', x => x.longSession && !x.daily, 'From the 4th game in a row onwards, your accuracy drops.', 'Set a session limit of three games, or stop after two losses in a row.');
  out.sort((a, b) => b.score - a.score);
  return { list: out.filter(x => x.score > 0.25), all: out, nErr: yErr.length, nMoves: S.you.length };
}
function med(a) { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; }
function pct(v) { return v == null ? '–' : Math.round(v * 100) + '%'; }

/* ---------- sacrifices: how often, how sound, and whether opponents cracked ---------- */
// An accepted sacrifice: after the opponent's reply and your next move you are still 2+ points down
// compared with before your move, and the engine's best line would not have lost that material anyway.
function sacrificeProfile(games) {
  const out = { you: { n: 0, games: 0, moves: 0, list: [] }, peers: { n: 0, games: 0, moves: 0, list: [] } };
  for (const g of games) {
    const me = g.meta.userColor, R = g.recs;
    for (const who of ['you', 'peers']) { out[who].games++; }
    for (let i = 0; i + 2 < R.length; i++) {
      const r = R[i]; const who = r.side === me ? 'you' : 'peers';
      out[who].moves++;
      if (r.piece === 'k' || r.cls === 'Forced') continue;
      const b0 = i > 0 ? -R[i - 1].bal : 0, b2 = -R[i + 1].bal, b3 = R[i + 2].bal;
      if (!(b2 <= b0 - 2 && b3 <= b0 - 2)) continue;
      const e = g.evals && g.evals[i];
      if (e && e.best && e.best !== r.uci && e.pv) {
        const c = load(r.fen); for (const u of e.pv.slice(0, 4)) if (!tryMove(c, u)) break;
        if (C.balance(c, r.side) <= b0 - 2) continue; // material was going anyway
      }
      let crack = 0; for (const k of [1, 3, 5]) { const o = R[i + k]; if (o && o.loss >= 10) { crack = 1; break; } }
      const res = g.meta.result; const sc = who === 'you' ? (res === 'win' ? 1 : res === 'draw' ? 0.5 : 0) : (res === 'loss' ? 1 : res === 'draw' ? 0.5 : 0);
      out[who].n++;
      out[who].list.push({ loss: r.uci === (e && e.best) ? 0 : r.loss, given: b0 - Math.min(b2, b3), crack, score: sc, san: r.san, fen: r.fen, ply: r.i, game: g.meta });
    }
  }
  for (const who of ['you', 'peers']) out[who] = summariseSacs(out[who]);
  return out;
}
function summariseSacs(o) {
  const L = o.list, n = L.length;
  const share = f => n ? L.filter(f).length / n : null;
  return Object.assign(o, {
    perGame: o.games ? n / o.games : null,
    sound: share(x => x.loss < 2), playable: share(x => x.loss >= 2 && x.loss < 6), speculative: share(x => x.loss >= 6 && x.loss < 15), unsound: share(x => x.loss >= 15),
    crack: share(x => x.crack), score: n ? L.reduce((a, x) => a + x.score, 0) / n : null,
    crackWhenUnsound: (() => { const u = L.filter(x => x.loss >= 6); return u.length ? u.filter(x => x.crack).length / u.length : null; })()
  });
}

/* per-error mechanics, filled in during game analysis */
function errorMechanics(fenBefore, uci, e1) {
  const out = {};
  if (!e1 || e1.terminal || !e1.best) return out;
  const c0 = load(fenBefore); const me = c0.turn(), op = other(me);
  const F0 = features(fenBefore);
  const c1 = load(fenBefore); const m = tryMove(c1, uci); if (!m) return out;
  const ref = C.uciObj(e1.best);
  const refMove = (() => { const t = load(c1.fen()); return tryMove(t, e1.best); })();
  if (!refMove) return out;
  out.threatIgnored = F0[me].enPrise.some(x => x.s === ref.to && x.s !== m.from) || (F0[me].enPrise.length > 0 && !F0[me].enPrise.some(x => x.s === m.from) && refMove.captured && F0[me].enPrise.some(x => x.s === refMove.to));
  const F1 = features(c1.fen());
  out.hope = F1[op].enPrise.length > F0[op].enPrise.length || /[+]/.test(m.san);
  const back = op === 'w' ? C.rOf(ref.to) < C.rOf(ref.from) : C.rOf(ref.to) > C.rOf(ref.from);
  out.refBackward = back && refMove.piece !== 'p';
  out.refPiece = refMove.piece;
  out.refQuiet = !refMove.captured && !/[+#]/.test(refMove.san);
  return out;
}

Object.assign(C, { humanLevel, humanMove, setSpread, getSpread, tilted, sacRef, sacrificeProfile, summariseSacs, PLAYER_NAMES, playerName, isOnline, rankRows, DIMS, DIM_LABEL, intents, planNotes, PERSONALITIES, priorWeights, priorTol, setFitted, layerFor, layerPick, zIntent, strengthAt, coachPickProbs, coachPick, scoreTest, valueSentence, mistakeCauses, errorMechanics });
})(typeof window !== 'undefined' ? window : globalThis);
